import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { STAGE_ROLE, type DocumentKind, type Stage } from "@/lib/domain";
import { isOfficeFile } from "@/lib/review";
import { readState, type RowChange } from "@/lib/workflow/state-machine";
import type { getDb } from "./db";
import {
  applications, documents, hospitals, notifications, requestedTests, stageSubmissions, users,
} from "./db/schema";
import { getStorage } from "./storage";

/** Loading and saving workflow state, shared by the student and the review services. */

export type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
export type Db = Tx | ReturnType<typeof getDb>;
export type Submission = typeof stageSubmissions.$inferSelect & { attachments: string[] };

/** With `lock`, no other decision or submission can change the application until commit. */
export async function loadApplication(db: Db, id: string, { lock = false } = {}) {
  const query = db.select().from(applications).where(eq(applications.id, id));
  const [application] = await (lock ? query.for("update") : query);
  if (!application) return null;
  // Read after the lock, so the rows are never older than the application.
  const submissions = await db.select().from(stageSubmissions)
    .where(eq(stageSubmissions.applicationId, id)).orderBy(asc(stageSubmissions.attempt));
  const tests = submissions.length === 0 ? [] : await db
    .select({ submissionId: requestedTests.submissionId, slip: requestedTests.slipDocumentId })
    .from(requestedTests).where(inArray(requestedTests.submissionId, submissions.map((row) => row.id)));
  const rows: Submission[] = submissions.map((row) => ({
    ...row,
    attachments: [
      row.attachedDocumentId,
      row.idCardDocumentId,
      ...tests.filter((test) => test.submissionId === row.id).map((test) => test.slip),
    ].filter((file) => file !== null),
  }));
  return { application, rows, state: readState(application, rows), facts: { ...application, submissions: rows } };
}

/** `sent` is stored on the row that becomes SUBMITTED. */
export async function applyChanges(
  tx: Tx, applicationId: string, changes: RowChange[],
  sent: { attachedDocumentId?: string; idCardDocumentId?: string; hospitalId?: string } = {},
) {
  for (const change of changes) {
    const submitted = change.type !== "invalidate" && change.status === "SUBMITTED"
      ? { ...sent, submittedAt: new Date() } : {};
    const where = and(
      eq(stageSubmissions.applicationId, applicationId),
      eq(stageSubmissions.stage, change.stage),
      eq(stageSubmissions.attempt, change.attempt),
    );
    if (change.type === "open") {
      const { stage, attempt, status } = change;
      await tx.insert(stageSubmissions).values({ applicationId, stage, attempt, status, ...submitted });
    } else if (change.type === "update") {
      await tx.update(stageSubmissions).set({ status: change.status, ...submitted }).where(where);
    } else {
      await tx.update(stageSubmissions).set({ invalidatedAt: new Date() }).where(where);
    }
  }
}

/** Notifies the active staff of the office that handles a stage: a campus office, TU or one hospital. */
export async function notifyOffice(
  tx: Tx, application: { id: string; campus: string }, message: string,
  to: { stage: Exclude<Stage, "HOSPITAL"> } | { stage: "HOSPITAL"; hospitalId: string },
) {
  const staff = await tx.select({ id: users.id }).from(users).where(and(
    eq(users.role, STAGE_ROLE[to.stage]),
    eq(users.isActive, true),
    to.stage === "HOSPITAL" ? eq(users.hospitalId, to.hospitalId)
      : to.stage === "TU" ? undefined : eq(users.campus, application.campus),
  ));
  if (staff.length)
    await tx.insert(notifications)
      .values(staff.map(({ id }) => ({ userId: id, applicationId: application.id, message })));
}

/**
 * Marks the files that still count. A file is outdated once its attempt was replaced or
 * invalidated, and an office's file also when its approval was withdrawn. A file sent along
 * again with a newer attempt still counts.
 */
export function markCurrent<T extends { id: string; submissionId: string | null; kind: DocumentKind }>(
  files: T[], rows: readonly Submission[],
) {
  const live = rows.filter((row) => !row.invalidatedAt
    && !rows.some((other) => other.stage === row.stage && other.attempt > row.attempt));
  return files.map((file) => {
    const current = isOfficeFile(file.kind)
      ? live.some((row) => row.id === file.submissionId && row.status === "APPROVED")
      : live.some((row) => row.id === file.submissionId || row.attachments.includes(file.id));
    return { ...file, current };
  });
}

/**
 * The file of a kind that still counts, for the server to stamp or attach, or null. `bytes` is
 * null if the stored file is missing or no longer matches its checksum.
 */
export async function currentFile(db: Db, applicationId: string, rows: readonly Submission[], kind: DocumentKind) {
  const files = await db.select().from(documents)
    .where(and(eq(documents.applicationId, applicationId), eq(documents.kind, kind)))
    .orderBy(desc(documents.createdAt));
  const file = markCurrent(files, rows).find(({ current }) => current);
  if (!file) return null;
  const stored = await getStorage().get(file.storageKey).catch(() => null);
  const intact = stored && createHash("sha256").update(stored).digest("hex") === file.sha256;
  return { ...file, bytes: intact ? stored : null };
}

/** The tests of one request to a hospital, or null at other stages and before it is sent. */
export async function getRequest(db: Db, submission: { id: string; hospitalId: string | null } | undefined) {
  if (!submission?.hospitalId) return null;
  const [hospital] = await db.select({ id: hospitals.id, name: hospitals.name }).from(hospitals)
    .where(eq(hospitals.id, submission.hospitalId));
  const tests = await db.select({
    id: requestedTests.id,
    name: requestedTests.name,
    slip: { id: documents.id, originalName: documents.originalName, mimeType: documents.mimeType },
  }).from(requestedTests)
    .leftJoin(documents, eq(documents.id, requestedTests.slipDocumentId))
    .where(eq(requestedTests.submissionId, submission.id)).orderBy(asc(requestedTests.position));
  return { hospital: hospital!, tests };
}
export type MedicalRequest = NonNullable<Awaited<ReturnType<typeof getRequest>>>;

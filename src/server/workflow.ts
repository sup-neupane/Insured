import { and, asc, eq } from "drizzle-orm";
import { STAGE_ROLE, type DocumentKind, type Stage } from "@/lib/domain";
import { isOfficeFile } from "@/lib/review";
import { readState, type RowChange } from "@/lib/workflow/state-machine";
import { canReadEvent, type Actor } from "./authorization/policy";
import type { getDb } from "./db";
import { applicationEvents, applications, notifications, stageSubmissions, users } from "./db/schema";

/** Loading and saving workflow state, shared by the student and the review services. */

export type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
export type Db = Tx | ReturnType<typeof getDb>;
type Submission = typeof stageSubmissions.$inferSelect;
type Event = typeof applicationEvents.$inferSelect;

/** With `lock`, no other decision or submission can change the application until commit. */
export async function loadApplication(db: Db, id: string, { lock = false } = {}) {
  const query = db.select().from(applications).where(eq(applications.id, id));
  const [application] = await (lock ? query.for("update") : query);
  if (!application) return null;
  // Read after the lock, so the rows are never older than the application.
  const rows = await db.select().from(stageSubmissions)
    .where(eq(stageSubmissions.applicationId, id)).orderBy(asc(stageSubmissions.attempt));
  return { application, rows, state: readState(application, rows), facts: { ...application, submissions: rows } };
}

export async function applyChanges(tx: Tx, applicationId: string, changes: RowChange[]) {
  for (const change of changes) {
    const submittedAt = change.type !== "invalidate" && change.status === "SUBMITTED" ? new Date() : undefined;
    const where = and(
      eq(stageSubmissions.applicationId, applicationId),
      eq(stageSubmissions.stage, change.stage),
      eq(stageSubmissions.attempt, change.attempt),
    );
    if (change.type === "open") {
      const { stage, attempt, status } = change;
      await tx.insert(stageSubmissions).values({ applicationId, stage, attempt, status, submittedAt });
    } else if (change.type === "update") {
      await tx.update(stageSubmissions).set({ status: change.status, submittedAt }).where(where);
    } else {
      await tx.update(stageSubmissions).set({ invalidatedAt: new Date() }).where(where);
    }
  }
}

/** Notifies the active staff of the office that handles a campus or TU stage. */
export async function notifyOffice(
  tx: Tx, application: { id: string; campus: string }, stage: Exclude<Stage, "HOSPITAL">, message: string,
) {
  const staff = await tx.select({ id: users.id }).from(users).where(and(
    eq(users.role, STAGE_ROLE[stage]),
    eq(users.isActive, true),
    stage === "TU" ? undefined : eq(users.campus, application.campus),
  ));
  if (staff.length)
    await tx.insert(notifications)
      .values(staff.map(({ id }) => ({ userId: id, applicationId: application.id, message })));
}

/**
 * Marks the files that still count. A file is outdated once its attempt was replaced or
 * invalidated, and an office's file also when its approval was withdrawn.
 */
export function markCurrent<T extends { submissionId: string | null; kind: DocumentKind }>(
  files: T[], rows: readonly Submission[],
) {
  return files.map((file) => {
    const row = rows.find(({ id }) => id === file.submissionId);
    const current = row !== undefined && !row.invalidatedAt
      && !rows.some((other) => other.stage === row.stage && other.attempt > row.attempt)
      && (!isOfficeFile(file.kind) || row.status === "APPROVED");
    return { ...file, current };
  });
}

/** The history the viewer may read, in the shape the pages show. */
export function describeEvents(viewer: Actor, events: Event[]) {
  return events
    .map(({ id, type, stage, comment, metadata, createdAt }) => ({
      id, type, stage, comment, createdAt,
      returnedTo: (metadata?.returnedTo as Stage | undefined) ?? null,
    }))
    .filter((event) => canReadEvent(viewer, event));
}
export type HistoryEvent = ReturnType<typeof describeEvents>[number];

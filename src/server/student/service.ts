import { createHash } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { TextBox, UploadKind } from "@/lib/letter";
import {
  readState, startApplication, studentMaySubmit, transition, type RowChange,
} from "@/lib/workflow/state-machine";
import { canViewApplication, type Actor } from "../authorization/policy";
import { getDb } from "../db";
import {
  applicationEvents, applications, documents, draftUploads, letterDrafts,
  notifications, stageSubmissions, users,
} from "../db/schema";
import { validateFile } from "../files/validate";
import { getStorage, newStorageKey } from "../storage";

export class StudentError extends Error {}
export type Student = Actor & { fullName: string };
type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Db = Tx | ReturnType<typeof getDb>;

async function activeApplication(db: Db, studentId: string) {
  const [application] = await db.select().from(applications)
    .where(and(eq(applications.studentId, studentId), eq(applications.status, "ACTIVE")));
  if (!application) return null;
  const rows = await db.select().from(stageSubmissions)
    .where(eq(stageSubmissions.applicationId, application.id));
  return { application, state: readState(application, rows) };
}

/** Editing and uploading are allowed only before, or after a return from, Campus Admin. */
export async function canEdit(studentId: string, db: Db = getDb()) {
  const active = await activeApplication(db, studentId);
  if (!active) return true;
  const { currentStage, stages } = active.state;
  return currentStage === "COLLEGE_ADMIN" && studentMaySubmit(currentStage, stages[currentStage].status);
}

/** Serializes every write by one student, then checks the stage is still open. */
async function lockStudent(tx: Tx, studentId: string) {
  await tx.execute(sql`select 1 from ${users} where id = ${studentId} for update`);
  if (!(await canEdit(studentId, tx))) throw new StudentError("Your application is already submitted.");
}

export async function getDraft(studentId: string) {
  const [draft] = await getDb().select().from(letterDrafts).where(eq(letterDrafts.studentId, studentId));
  return { boxes: (draft?.boxes ?? []) as TextBox[], revision: draft?.revision ?? 0 };
}

export function saveDraft(studentId: string, boxes: TextBox[], revision: number) {
  return getDb().transaction(async (tx) => {
    await lockStudent(tx, studentId);
    const [current] = await tx.select().from(letterDrafts).where(eq(letterDrafts.studentId, studentId));
    if ((current?.revision ?? 0) !== revision)
      throw new StudentError("This draft was saved elsewhere. Reload before saving.");
    const values = { boxes, revision: revision + 1, updatedAt: new Date() };
    await tx.insert(letterDrafts).values({ studentId, ...values })
      .onConflictDoUpdate({ target: letterDrafts.studentId, set: values });
    return revision + 1;
  });
}

export function getUploads(studentId: string) {
  return getDb().select().from(draftUploads).where(eq(draftUploads.studentId, studentId));
}

export async function saveUpload(studentId: string, kind: UploadKind, name: string, bytes: Uint8Array) {
  const meta = await validateFile(name, bytes);
  const storage = getStorage();
  const storageKey = newStorageKey();
  await storage.put(storageKey, bytes);
  try {
    const replaced = await getDb().transaction(async (tx) => {
      await lockStudent(tx, studentId);
      const [old] = await tx.delete(draftUploads)
        .where(and(eq(draftUploads.studentId, studentId), eq(draftUploads.kind, kind))).returning();
      await tx.insert(draftUploads).values({ studentId, kind, storageKey, ...meta });
      return old;
    });
    if (replaced) await storage.delete(replaced.storageKey);
  } catch (error) {
    await storage.delete(storageKey);
    throw error;
  }
}

export async function readUpload(studentId: string, id: string) {
  const [file] = await getDb().select().from(draftUploads)
    .where(and(eq(draftUploads.id, id), eq(draftUploads.studentId, studentId)));
  return file ? { ...file, bytes: await getStorage().get(file.storageKey) } : null;
}

export async function readDocument(viewer: Actor, id: string) {
  const [row] = await getDb().select({ file: documents, application: applications })
    .from(documents)
    .innerJoin(applications, eq(applications.id, documents.applicationId))
    .where(eq(documents.id, id));
  if (!row) return null;
  const submissions = await getDb().select().from(stageSubmissions)
    .where(eq(stageSubmissions.applicationId, row.application.id))
    .orderBy(asc(stageSubmissions.attempt));
  if (!canViewApplication(viewer, { ...row.application, submissions })) return null;
  return { ...row.file, bytes: await getStorage().get(row.file.storageKey) };
}

async function applyChanges(tx: Tx, applicationId: string, changes: RowChange[]) {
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

/** `ids` are the files the student previewed. */
export function submitApplication(student: Student, ids: { letter: string; idCard: string }) {
  return getDb().transaction(async (tx) => {
    await lockStudent(tx, student.id);
    const uploads = await tx.select().from(draftUploads).where(eq(draftUploads.studentId, student.id));
    const letter = uploads.find((u) => u.kind === "FSU_LETTER" && u.id === ids.letter);
    const idCard = uploads.find((u) => u.kind === "STUDENT_ID" && u.id === ids.idCard);
    if (!letter || !idCard)
      throw new StudentError("Upload both files, or reload if you changed them elsewhere.");
    for (const file of [letter, idCard]) {
      const bytes = await getStorage().get(file.storageKey);
      if (createHash("sha256").update(bytes).digest("hex") !== file.sha256)
        throw new StudentError("A stored file is damaged. Upload it again.");
    }

    const active = await activeApplication(tx, student.id);
    const started = active ? null : startApplication();
    const before = active?.state ?? started!.state;
    const result = transition(before, "STUDENT", { type: "SUBMIT" });
    if (!result.ok || before.currentStage !== "COLLEGE_ADMIN")
      throw new StudentError("This application cannot be submitted now.");

    const application = active?.application ?? (await tx.insert(applications)
      .values({ studentId: student.id, campus: student.campus! }).returning())[0]!;
    await applyChanges(tx, application.id, [...(started?.changes ?? []), ...result.changes]);

    const stage = "COLLEGE_ADMIN" as const;
    const [submission] = await tx.select().from(stageSubmissions)
      .where(and(eq(stageSubmissions.applicationId, application.id), eq(stageSubmissions.stage, stage)))
      .orderBy(desc(stageSubmissions.attempt)).limit(1);
    const event = {
      applicationId: application.id, submissionId: submission!.id,
      actorId: student.id, actorRole: "STUDENT" as const, stage,
    };
    if (started) await tx.insert(applicationEvents).values({ ...event, type: "CREATED", toStatus: "DRAFT" });

    for (const { id: _id, studentId: _s, createdAt: _c, ...file } of [letter, idCard]) {
      const [document] = await tx.insert(documents).values({
        ...file, applicationId: application.id, submissionId: submission!.id, uploadedBy: student.id,
      }).returning();
      await tx.insert(applicationEvents).values({ ...event, type: "UPLOADED", documentId: document!.id });
    }
    await tx.insert(applicationEvents).values({
      ...event, type: "SUBMITTED", fromStatus: before.stages[stage].status, toStatus: "SUBMITTED",
    });
    await tx.delete(draftUploads).where(eq(draftUploads.studentId, student.id));

    const admins = await tx.select({ id: users.id }).from(users).where(and(
      eq(users.role, "COLLEGE_ADMIN"), eq(users.campus, application.campus), eq(users.isActive, true),
    ));
    if (admins.length)
      await tx.insert(notifications).values(admins.map((admin) => ({
        userId: admin.id, applicationId: application.id,
        message: `${student.fullName} submitted an application.`,
      })));
    return application.id;
  });
}

export async function getDashboard(studentId: string) {
  const db = getDb();
  const [application] = await db.select().from(applications)
    .where(eq(applications.studentId, studentId)).orderBy(desc(applications.createdAt)).limit(1);
  if (!application) return null;
  const rows = await db.select().from(stageSubmissions)
    .where(eq(stageSubmissions.applicationId, application.id));
  const files = await db.select().from(documents)
    .where(eq(documents.applicationId, application.id)).orderBy(desc(documents.createdAt));
  const history = await db.select().from(applicationEvents)
    .where(eq(applicationEvents.applicationId, application.id)).orderBy(desc(applicationEvents.id));
  return { application, state: readState(application, rows), files, history };
}
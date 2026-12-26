import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { DOCUMENT_LABELS, type DocumentKind, type Stage } from "@/lib/domain";
import type { LetterFields, UploadKind } from "@/lib/letter";
import { startApplication, studentMaySubmit, transition } from "@/lib/workflow/state-machine";
import { canReadDocument, type Actor } from "../authorization/policy";
import { getDb } from "../db";
import {
  applicationEvents, applications, documents, draftUploads, letterDrafts,
  stageSubmissions, users,
} from "../db/schema";
import { validateFile } from "../files/validate";
import { getDecisions, getHistory } from "../history";
import { getStorage, newStorageKey } from "../storage";
import {
  applyChanges, currentFile, getRequest, loadApplication, markCurrent, notifyOffice,
  type Db, type Submission, type Tx,
} from "../workflow";

export class StudentError extends Error {}
export type Student = Actor & { fullName: string };

async function activeApplication(db: Db, studentId: string) {
  const [application] = await db.select({ id: applications.id }).from(applications)
    .where(and(eq(applications.studentId, studentId), eq(applications.status, "ACTIVE")));
  return application ? loadApplication(db, application.id) : null;
}

/** Editing and uploading are allowed only before, or after a return from, Campus Admin. */
export async function canEdit(studentId: string, db: Db = getDb()) {
  const active = await activeApplication(db, studentId);
  if (!active) return true;
  const { currentStage, stages } = active.state;
  return currentStage === "COLLEGE_ADMIN" && studentMaySubmit(currentStage, stages[currentStage].status);
}

/**
 * Serializes every write by one student, also with office decisions on their application.
 * NO KEY UPDATE lets a decision insert a notification for this student meanwhile, so the
 * two locks cannot deadlock.
 */
async function lockStudent(tx: Tx, studentId: string) {
  await tx.execute(sql`select 1 from ${users} where id = ${studentId} for no key update`);
  await tx.execute(sql`select 1 from ${applications}
    where student_id = ${studentId} and status = 'ACTIVE' for update`);
}

/** Locks the student, then checks the letter may still be changed. */
async function lockEditable(tx: Tx, studentId: string) {
  await lockStudent(tx, studentId);
  if (!(await canEdit(studentId, tx))) throw new StudentError("Your application is already submitted.");
}

export async function getDraft(studentId: string) {
  const [draft] = await getDb().select().from(letterDrafts).where(eq(letterDrafts.studentId, studentId));
  const fields = draft?.fields ?? null;
  // Drafts from before signatures were uploaded hold a drawing, which is no longer used.
  if (fields && typeof fields.signature !== "string") fields.signature = "";
  return { fields, revision: draft?.revision ?? 0 };
}

export function saveDraft(studentId: string, fields: LetterFields, revision: number) {
  return getDb().transaction(async (tx) => {
    await lockEditable(tx, studentId);
    const [current] = await tx.select().from(letterDrafts).where(eq(letterDrafts.studentId, studentId));
    if ((current?.revision ?? 0) !== revision)
      throw new StudentError("This draft was saved elsewhere. Reload before saving.");
    const values = { fields, revision: revision + 1, updatedAt: new Date() };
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
      await lockEditable(tx, studentId);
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
  return file ? { ...file, body: await getStorage().stream(file.storageKey) } : null;
}

/** Every read is recorded with its reader before the file is handed out. */
export async function readDocument(viewer: Actor, id: string, purpose: "preview" | "download" = "preview") {
  const [file] = await getDb().select().from(documents).where(eq(documents.id, id));
  const loaded = file && (await loadApplication(getDb(), file.applicationId));
  if (!loaded || !canReadDocument(viewer, loaded.facts, file)) return null;
  const { application, rows } = loaded;
  await getDb().insert(applicationEvents).values({
    applicationId: application.id,
    submissionId: file.submissionId,
    documentId: file.id,
    actorId: viewer.id,
    actorRole: viewer.role,
    type: "DOWNLOADED",
    stage: rows.find((row) => row.id === file.submissionId)?.stage ?? application.currentStage,
    metadata: { purpose },
  });
  return { ...file, body: await getStorage().stream(file.storageKey) };
}

async function isIntact(file: { storageKey: string; sha256: string }) {
  const bytes = await getStorage().get(file.storageKey);
  return createHash("sha256").update(bytes).digest("hex") === file.sha256;
}

/** `ids` are the files the student previewed. */
export function submitApplication(student: Student, ids: { letter: string; idCard: string }) {
  return getDb().transaction(async (tx) => {
    await lockEditable(tx, student.id);
    const uploads = await tx.select().from(draftUploads).where(eq(draftUploads.studentId, student.id));
    const letter = uploads.find((u) => u.kind === "FSU_LETTER" && u.id === ids.letter);
    const idCard = uploads.find((u) => u.kind === "STUDENT_ID" && u.id === ids.idCard);
    if (!letter || !idCard)
      throw new StudentError("Upload both files, or reload if you changed them elsewhere.");
    for (const file of [letter, idCard])
      if (!(await isIntact(file))) throw new StudentError("A stored file is damaged. Upload it again.");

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

    await notifyOffice(tx, application, `${student.fullName} submitted an application.`, { stage });
    return application.id;
  });
}

const NOT_NOW = "This application cannot be submitted now.";

/** The application if the student may submit it at one of `stages` now. Checks only. */
export async function submittable(db: Db, studentId: string, stages: readonly Stage[]) {
  const active = await activeApplication(db, studentId);
  const stage = active?.state.currentStage;
  if (!active || !stage || !stages.includes(stage)) throw new StudentError(NOT_NOW);
  const result = transition(active.state, "STUDENT", { type: "SUBMIT" });
  if (!result.ok) throw new StudentError(NOT_NOW);
  return { ...active, stage, status: active.state.stages[stage].status, result };
}
type Submittable = Awaited<ReturnType<typeof submittable>>;

/** Like `submittable`, with the application locked until commit. */
export async function lockSubmittable(tx: Tx, studentId: string, stages: readonly Stage[]) {
  await lockStudent(tx, studentId);
  return submittable(tx, studentId, stages);
}

/** Saves the new status and its event, and returns the submission's id. */
export async function saveSubmission(
  tx: Tx, student: Student, { application, stage, status, result }: Submittable,
  { note, ...sent }: { note?: string; attachedDocumentId?: string; idCardDocumentId?: string; hospitalId?: string },
): Promise<string> {
  await applyChanges(tx, application.id, result.changes, sent);
  const [submission] = await tx.select({ id: stageSubmissions.id }).from(stageSubmissions).where(and(
    eq(stageSubmissions.applicationId, application.id),
    eq(stageSubmissions.stage, stage),
    eq(stageSubmissions.attempt, result.state.stages[stage].attempt),
  ));
  await tx.insert(applicationEvents).values({
    applicationId: application.id, submissionId: submission!.id, documentId: sent.attachedDocumentId,
    actorId: student.id, actorRole: "STUDENT", stage, type: "SUBMITTED",
    fromStatus: status, toStatus: "SUBMITTED", comment: note || null,
  });
  return submission!.id;
}

/** The id of the current file of a kind, for the server to attach. The student never names it. */
export async function approvedOriginal(
  tx: Tx, applicationId: string, rows: readonly Submission[], kind: DocumentKind,
): Promise<string> {
  const original = await currentFile(tx, applicationId, rows, kind);
  if (!original) throw new StudentError(NOT_NOW);
  if (!original.bytes)
    throw new StudentError(`The stored file "${DOCUMENT_LABELS[kind]}" is damaged. Tell your campus office.`);
  return original.id;
}

async function sendPapers(
  tx: Tx, student: Student, target: Submittable, { note, message }: { note?: string; message: string },
) {
  const { application, rows, stage } = target;
  if (stage === "HOSPITAL") throw new StudentError(NOT_NOW);
  const attachedDocumentId = stage === "TU"
    ? await approvedOriginal(tx, application.id, rows, "SIGNED_CAMPUS_LETTER") : undefined;
  // Academic Wing forwards the ID card itself when it approves.
  const idCardDocumentId = stage === "CAMPUS_CHIEF" || stage === "TU"
    ? await approvedOriginal(tx, application.id, rows, "STUDENT_ID") : undefined;
  await saveSubmission(tx, student, target, { note, attachedDocumentId, idCardDocumentId });
  await notifyOffice(tx, application, message, { stage });
}

/**
 * Sends the Campus Chief's signed letter to TU. Only for applications that reached TU as a draft,
 * before Campus Chief's approval forwarded them automatically.
 */
export function submitToTu(student: Student) {
  return getDb().transaction(async (tx) => {
    const target = await lockSubmittable(tx, student.id, ["TU"]);
    if (target.status !== "DRAFT") throw new StudentError(NOT_NOW);
    await sendPapers(tx, student, target, { message: `${student.fullName} submitted a signed campus letter.` });
  });
}

/**
 * After Academic Wing or Campus Chief rejects, or TU rejects or asks for a revision: sends the
 * same approved papers to that office again with an explanation. New papers would need Campus
 * Admin's stamp, so they are only possible when a campus office requests a revision.
 */
export function resubmit(student: Student, note: string) {
  return getDb().transaction(async (tx) => {
    const target = await lockSubmittable(tx, student.id, ["ACADEMIC_WING", "CAMPUS_CHIEF", "TU"]);
    if (target.status === "DRAFT") throw new StudentError(NOT_NOW);
    await sendPapers(tx, student, target, {
      note, message: `${student.fullName} submitted their application again.`,
    });
  });
}

/** One of the student's applications, by default the newest, and a list of all of them. */
export async function getDashboard(student: Actor, id?: string, historyPage = 0) {
  const db = getDb();
  const all = await db.select({
    id: applications.id, status: applications.status, createdAt: applications.createdAt,
  }).from(applications).where(eq(applications.studentId, student.id)).orderBy(desc(applications.createdAt));
  const chosen = id ? all.find((application) => application.id === id) : all[0];
  if (!chosen) return null;
  const { application, rows, state, facts } = (await loadApplication(db, chosen.id))!;
  const files = await db.select().from(documents)
    .where(eq(documents.applicationId, application.id)).orderBy(desc(documents.createdAt));
  const [history, decisions] = await Promise.all([
    getHistory(student, application.id, facts, historyPage),
    getDecisions(student, application.id, facts),
  ]);
  return {
    applications: all,
    application,
    state,
    /** The newest request sent to a hospital. */
    request: await getRequest(db, rows.findLast((row) => row.stage === "HOSPITAL" && row.status !== "DRAFT")),
    files: markCurrent(files.filter((file) => canReadDocument(student, facts, file)), rows),
    ...history,
    decisions,
  };
}

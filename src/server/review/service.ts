import { and, desc, eq, ne } from "drizzle-orm";
import { STAGE_LABELS, type Stage } from "@/lib/domain";
import { MAX_COMMENT, REVIEWS } from "@/lib/review";
import { officeMayDecide, transition, type Action, type ReturnTarget } from "@/lib/workflow/state-machine";
import {
  canDecide, canReadDocument, canViewApplication, latestReceived, stageOf, type Actor,
} from "../authorization/policy";
import { getDb } from "../db";
import {
  applicationEvents, applications, documents, notifications, stageSubmissions, users,
} from "../db/schema";
import { validateFile } from "../files/validate";
import { getStorage, newStorageKey } from "../storage";
import { applyChanges, describeEvents, getRequest, loadApplication, markCurrent, notifyOffice } from "../workflow";

export class ReviewError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) {
    super(message);
  }
}

export type Decision = { comment: string } & (
  | { type: "APPROVE"; file: { name: string; bytes: Uint8Array } | null }
  | { type: "REJECT" }
  | { type: "RETURN"; to: ReturnTarget }
);

type Loaded = NonNullable<Awaited<ReturnType<typeof loadApplication>>>;

/** Runs the access rules and the state machine for a decision on one exact attempt. */
function check(office: Actor, loaded: Loaded | null, submissionId: string, action: Action) {
  if (!loaded || !canViewApplication(office, loaded.facts)) throw new ReviewError("Not found.", 404);
  const stage = loaded.state.currentStage;
  // Rows come oldest attempt first. An older attempt means the page was out of date.
  const latest = loaded.rows.findLast((row) => row.stage === stage);
  if (!canDecide(office, loaded.facts) || latest?.id !== submissionId)
    throw new ReviewError("This application is no longer waiting for this decision. Reload the page.", 409);
  const result = transition(loaded.state, office.role, action);
  if (!result.ok) {
    if (result.reason === "INVALID_RETURN_TARGET")
      throw new ReviewError("This office cannot return an application there.", 400);
    throw new ReviewError("This application was already decided. Reload the page.", 409);
  }
  return { stage, status: loaded.state.stages[stage].status, result };
}

/** Saves the status, file, event and notifications of one decision, or none of them. */
export async function decide(office: Actor, submissionId: string, decision: Decision) {
  const action: Action =
    decision.type === "RETURN" ? { type: "RETURN", to: decision.to } : { type: decision.type };
  const comment = decision.comment.trim();

  const [target] = await getDb().select({ applicationId: stageSubmissions.applicationId })
    .from(stageSubmissions).where(eq(stageSubmissions.id, submissionId));
  if (!target) throw new ReviewError("Not found.", 404);
  const { applicationId } = target;
  // Checked again under the lock; here it stops outsiders before their file is read or stored.
  check(office, await loadApplication(getDb(), applicationId), submissionId, action);

  if (comment.length > MAX_COMMENT)
    throw new ReviewError(`A comment can have up to ${MAX_COMMENT} characters.`, 400);
  if (decision.type !== "APPROVE" && !comment)
    throw new ReviewError("Write a comment that explains what is wrong.", 400);
  if (decision.type === "APPROVE" && !decision.file)
    throw new ReviewError("Upload the scanned file to approve.", 400);

  const upload = decision.type === "APPROVE" ? decision.file : null;
  const file = upload && {
    ...(await validateFile(upload.name, upload.bytes)),
    storageKey: newStorageKey(),
  };
  if (file) await getStorage().put(file.storageKey, upload!.bytes);

  try {
    await getDb().transaction(async (tx) => {
      const loaded = await loadApplication(tx, applicationId, { lock: true });
      const { stage, status, result } = check(office, loaded, submissionId, action);
      const { application } = loaded!;
      const config = REVIEWS[stage];

      if (file) {
        const same = await tx.$count(documents, and(
          eq(documents.applicationId, applicationId),
          eq(documents.kind, config.input),
          eq(documents.sha256, file.sha256),
        ));
        if (same > 0)
          throw new ReviewError("This is the file you downloaded. Upload the finished scan instead.", 400);
      }

      await applyChanges(tx, applicationId, result.changes);
      const { currentStage, status: applicationStatus } = result.state;
      await tx.update(applications).set({
        currentStage,
        status: applicationStatus,
        completedAt: applicationStatus === "COMPLETED" ? new Date() : null,
      }).where(eq(applications.id, applicationId));

      // Approving a letter that came back opens a new attempt, so look the row up again.
      const [submission] = await tx.update(stageSubmissions)
        .set({ decidedAt: new Date(), decidedBy: office.id })
        .where(and(
          eq(stageSubmissions.applicationId, applicationId),
          eq(stageSubmissions.stage, stage),
          eq(stageSubmissions.attempt, result.state.stages[stage].attempt),
        )).returning();

      const [document] = file
        ? await tx.insert(documents).values({
            ...file, applicationId, submissionId: submission!.id, kind: config.output, uploadedBy: office.id,
          }).returning()
        : [];

      await tx.insert(applicationEvents).values({
        applicationId,
        submissionId: submission!.id,
        documentId: document?.id,
        actorId: office.id,
        actorRole: office.role,
        type: ({ APPROVE: "APPROVED", REJECT: "REJECTED", RETURN: "RETURNED" } as const)[action.type as Decision["type"]],
        stage,
        fromStatus: status,
        toStatus: submission!.status,
        comment: comment || null,
        metadata: action.type === "RETURN" ? { returnedTo: currentStage } : null,
      });

      await tx.insert(notifications).values({
        userId: application.studentId, applicationId, message: studentMessage(stage, action),
      });
      const opened = result.state.stages[currentStage].status;
      if (currentStage !== stage && currentStage !== "HOSPITAL" && officeMayDecide(currentStage, opened)) {
        const [student] = await tx.select({ name: users.fullName }).from(users)
          .where(eq(users.id, application.studentId));
        await notifyOffice(tx, application, action.type === "RETURN"
          ? `${STAGE_LABELS[stage]} returned the letter for ${student!.name}.`
          : `${STAGE_LABELS[stage]} forwarded the application of ${student!.name}.`, { stage: currentStage });
      }
    });
  } catch (error) {
    if (file) await getStorage().delete(file.storageKey);
    throw error;
  }
}

function studentMessage(stage: Stage, action: Action): string {
  const office = STAGE_LABELS[stage];
  if (action.type === "APPROVE") return REVIEWS[stage].approvedMessage;
  if (action.type === "REJECT") return `${office} rejected your application. Read the comment to see why.`;
  if (action.type === "RETURN" && action.to === "ACADEMIC_WING")
    return `${office} returned your campus letter to Academic Wing for correction.`;
  return `${office} asked you for a revision. Read the comment to see what to correct.`;
}

/** One application as an office may see it, or null. */
export async function getReview(office: Actor, applicationId: string) {
  const db = getDb();
  const own = stageOf(office.role);
  const loaded = await loadApplication(db, applicationId);
  if (!own || !loaded || !canViewApplication(office, loaded.facts)) return null;

  const { application, rows, state, facts } = loaded;
  const submission = rows.find((row) => row.id === latestReceived(office, facts)?.id)!;
  const [[student], files, events, request] = await Promise.all([
    db.select({ fullName: users.fullName, rollNumber: users.rollNumber, campus: users.campus })
      .from(users).where(eq(users.id, application.studentId)),
    db.select().from(documents)
      .where(eq(documents.applicationId, applicationId)).orderBy(desc(documents.createdAt)),
    db.select().from(applicationEvents)
      .where(and(eq(applicationEvents.applicationId, applicationId), ne(applicationEvents.type, "DOWNLOADED")))
      .orderBy(desc(applicationEvents.id)),
    getRequest(db, submission),
  ]);
  return {
    application,
    state,
    student: student!,
    submission,
    request,
    waiting: application.status === "ACTIVE" && canDecide(office, facts)
      && officeMayDecide(own, state.stages[own].status),
    files: markCurrent(files.filter((file) => canReadDocument(office, facts, file)), rows),
    history: describeEvents(office, facts, events),
  };
}

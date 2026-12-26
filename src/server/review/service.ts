import { and, desc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { STAGE_LABELS, type Stage } from "@/lib/domain";
import { MAX_SIGNATURE_CHARS, type StampPlacement } from "@/lib/letter";
import { pngSize, StampError, stampPdf, type Signature } from "@/lib/pdf/stamp";
import { MAX_COMMENT, REVIEWS } from "@/lib/review";
import { officeMayDecide, transition, type Action, type ReturnTarget } from "@/lib/workflow/state-machine";
import {
  canDecide, canReadDocument, canViewApplication, latestReceived, stageOf, type Actor,
} from "../authorization/policy";
import { getDb } from "../db";
import {
  applicationEvents, applications, documents, notifications, stageSubmissions, users,
} from "../db/schema";
import { describeFile, validateFile } from "../files/validate";
import { getHistory } from "../history";
import { readStamp } from "../stamp";
import { getStorage, newStorageKey } from "../storage";
import { applyChanges, currentFile, getRequest, loadApplication, markCurrent, notifyOffice } from "../workflow";

export class ReviewError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 503) {
    super(message);
  }
}

type Stamping = { sourceId: string; placement: StampPlacement; signature?: Signature };

export type Decision = { comment: string } & (
  | {
      type: "APPROVE";
      /** A finished scan. */
      file: { name: string; bytes: Uint8Array } | null;
      /** Or where to stamp the document the officer previewed. */
      stamp?: Stamping;
    }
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

/** The browser sends a small PNG. Anything else did not come from the form. */
async function checkSignature(image: Uint8Array) {
  const invalid = new ReviewError("The signature image is not valid. Upload it again.", 400);
  if (image.length > MAX_SIGNATURE_CHARS) throw invalid;
  await validateFile("signature.png", image).catch(() => {
    throw invalid;
  });
  const { width, height } = pngSize(image);
  if (!width || !height || width > 2000 || height > 2000) throw invalid;
  await (await PDFDocument.create()).embedPng(image).catch(() => {
    throw invalid;
  });
}

/** Stamps the document the office received. The officer names it only to prove they saw this one. */
async function stampInput(
  { state, rows, application }: Loaded, { sourceId, placement, signature }: Stamping,
) {
  const { input, stamp } = REVIEWS[state.currentStage];
  if (!stamp) throw new ReviewError("This office does not stamp on screen. Upload the file instead.", 400);
  if (stamp.signature && !signature) throw new ReviewError("Upload your signature to approve.", 400);
  if (!stamp.signature && signature) throw new ReviewError("This office does not sign on screen.", 400);
  if (signature) await checkSignature(signature.image);
  const source = await currentFile(getDb(), application.id, rows, input);
  if (source?.id !== sourceId)
    throw new ReviewError("The document changed since you opened it. Reload the page.", 409);
  if (!source.bytes) throw new ReviewError("The stored document is damaged. It cannot be stamped.", 409);
  const image = await readStamp(state.currentStage, application.campus);
  if (!image) throw new ReviewError("The stamp image is missing on the server. Upload a scan instead.", 503);
  try {
    const bytes = await stampPdf(source.bytes, source.mimeType, image, placement, signature);
    const name = `${source.originalName.replace(/\.[^.]*$/, "")}-stamped.pdf`;
    return { bytes, file: describeFile(name, "application/pdf", bytes) };
  } catch (error) {
    if (error instanceof StampError) throw new ReviewError(error.message, 400);
    throw error;
  }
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
  const seen = await loadApplication(getDb(), applicationId);
  check(office, seen, submissionId, action);

  if (comment.length > MAX_COMMENT)
    throw new ReviewError(`A comment can have up to ${MAX_COMMENT} characters.`, 400);
  if (decision.type !== "APPROVE" && !comment)
    throw new ReviewError("Write a comment that explains what is wrong.", 400);
  const upload = decision.type === "APPROVE" ? decision.file : null;
  const stamp = decision.type === "APPROVE" ? decision.stamp : undefined;
  if (decision.type === "APPROVE" && !upload && !stamp)
    throw new ReviewError("Upload the scanned file to approve.", 400);
  if (upload && stamp) throw new ReviewError("Send either a stamp position or a file, not both.", 400);

  // Stamped before the lock: this exact attempt is checked again under it, and the document an
  // attempt received never changes.
  const output = stamp ? await stampInput(seen!, stamp)
    : upload && { bytes: upload.bytes, file: await validateFile(upload.name, upload.bytes) };
  const storageKey = newStorageKey();

  try {
    if (output) await getStorage().put(storageKey, output.bytes);
    await getDb().transaction(async (tx) => {
      const loaded = await loadApplication(tx, applicationId, { lock: true });
      const { stage, status, result } = check(office, loaded, submissionId, action);
      const { application } = loaded!;
      const config = REVIEWS[stage];

      if (upload) {
        const same = await tx.$count(documents, and(
          eq(documents.applicationId, applicationId),
          eq(documents.kind, config.input),
          eq(documents.sha256, output!.file.sha256),
        ));
        if (same > 0)
          throw new ReviewError("This is the file you downloaded. Upload the finished scan instead.", 400);
      }

      const forwards = action.type === "APPROVE" && (stage === "ACADEMIC_WING" || stage === "CAMPUS_CHIEF");
      const idCard = forwards ? await currentFile(tx, applicationId, loaded!.rows, "STUDENT_ID") : null;
      if (forwards && !idCard?.bytes)
        throw new ReviewError("The student's ID card is missing or damaged. Request a revision instead.", 409);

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

      let documentId: string | undefined;
      if (output) {
        const [document] = await tx.insert(documents).values({
          ...output.file, storageKey, applicationId, submissionId: submission!.id, kind: config.output, uploadedBy: office.id,
        }).returning({ id: documents.id });
        documentId = document!.id;
      }
      // The next office gets the ID card, and TU also the letter that was just saved.
      if (idCard)
        await tx.update(stageSubmissions)
          .set({ idCardDocumentId: idCard.id, ...(currentStage === "TU" && { attachedDocumentId: documentId }) })
          .where(and(
            eq(stageSubmissions.applicationId, applicationId),
            eq(stageSubmissions.stage, currentStage),
            eq(stageSubmissions.attempt, result.state.stages[currentStage].attempt),
          ));

      await tx.insert(applicationEvents).values({
        applicationId,
        submissionId: submission!.id,
        documentId,
        actorId: office.id,
        actorRole: office.role,
        type: ({ APPROVE: "APPROVED", REJECT: "REJECTED", RETURN: "RETURNED" } as const)[action.type as Decision["type"]],
        stage,
        fromStatus: status,
        toStatus: submission!.status,
        comment: comment || null,
        metadata: action.type === "RETURN" ? { returnedTo: currentStage }
          : action.type === "APPROVE"
            ? { method: stamp ? "STAMP" : "MANUAL_UPLOAD", placement: stamp?.placement ?? null,
              ...(stamp?.signature && { signaturePlacement: stamp.signature.placement }) }
            : null,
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
    if (output) await getStorage().delete(storageKey);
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
export async function getReview(office: Actor, applicationId: string, historyPage = 0) {
  const db = getDb();
  const own = stageOf(office.role);
  const loaded = await loadApplication(db, applicationId);
  if (!own || !loaded || !canViewApplication(office, loaded.facts)) return null;

  const { application, rows, state, facts } = loaded;
  const submission = rows.find((row) => row.id === latestReceived(office, facts)?.id)!;
  const [[student], files, history, request] = await Promise.all([
    db.select({ fullName: users.fullName, rollNumber: users.rollNumber, campus: users.campus })
      .from(users).where(eq(users.id, application.studentId)),
    db.select().from(documents)
      .where(eq(documents.applicationId, applicationId)).orderBy(desc(documents.createdAt)),
    getHistory(office, applicationId, facts, historyPage),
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
    ...history,
  };
}

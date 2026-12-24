import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "../db";
import { applicationEvents, documents, hospitals, requestedTests } from "../db/schema";
import { validateFile } from "../files/validate";
import { getStorage, newStorageKey } from "../storage";
import {
  approvedOriginal, lockSubmittable, saveSubmission, StudentError, submittable, type Student,
} from "../student/service";
import { notifyOffice } from "../workflow";

/** The student's request for medical tests. Nothing in it may reach a log or a notification. */

export type RequestInput = {
  hospitalId: string;
  note: string;
  tests: {
    name: string;
    /** A new doctor's slip. Wins over `keepSlipId`. */
    slip?: { name: string; bytes: Uint8Array };
    keepSlipId?: string;
  }[];
};

export function getActiveHospitals() {
  return getDb().select({ id: hospitals.id, name: hospitals.name }).from(hospitals)
    .where(eq(hospitals.isActive, true)).orderBy(asc(hospitals.name));
}

/** Sends the tests, their slips and TU's letter to the chosen hospital, or saves nothing. */
export async function submitRequest(student: Student, { hospitalId, note, tests }: RequestInput) {
  // Checked again under the lock; here it stops a wrong request before its files are stored.
  await submittable(getDb(), student.id, ["HOSPITAL"]);

  const slips = await Promise.all(tests.map(async ({ slip }) => slip && {
    bytes: slip.bytes,
    file: { ...(await validateFile(slip.name, slip.bytes)), storageKey: newStorageKey() },
  }));
  const storage = getStorage();

  try {
    for (const slip of slips) if (slip) await storage.put(slip.file.storageKey, slip.bytes);

    await getDb().transaction(async (tx) => {
      const target = await lockSubmittable(tx, student.id, ["HOSPITAL"]);
      const { application, rows, stage } = target;
      const [hospital] = await tx.select({ id: hospitals.id }).from(hospitals)
        .where(and(eq(hospitals.id, hospitalId), eq(hospitals.isActive, true))).for("share");
      if (!hospital) throw new StudentError("Choose a hospital from the list.");

      const kept = tests.flatMap(({ slip, keepSlipId }) => (!slip && keepSlipId ? [keepSlipId] : []));
      const known = new Set(kept.length === 0 ? [] : (await tx.select({ id: documents.id }).from(documents).where(and(
        eq(documents.applicationId, application.id),
        eq(documents.kind, "DOCTOR_SLIP"),
        inArray(documents.id, kept),
      ))).map(({ id }) => id));
      if (kept.some((id) => !known.has(id)))
        throw new StudentError("A doctor's slip is no longer available. Choose the file again.");

      const attachedDocumentId = await approvedOriginal(tx, application.id, rows, "TU_LETTER");
      const submissionId = await saveSubmission(tx, student, target, { note, hospitalId, attachedDocumentId });

      for (const [position, { name, keepSlipId }] of tests.entries()) {
        const slip = slips[position];
        let slipDocumentId = slip ? undefined : keepSlipId;
        if (slip) {
          const [document] = await tx.insert(documents).values({
            ...slip.file, applicationId: application.id, submissionId, kind: "DOCTOR_SLIP", uploadedBy: student.id,
          }).returning({ id: documents.id });
          slipDocumentId = document!.id;
          await tx.insert(applicationEvents).values({
            applicationId: application.id, submissionId, documentId: slipDocumentId,
            actorId: student.id, actorRole: "STUDENT", stage, type: "UPLOADED",
          });
        }
        await tx.insert(requestedTests).values({ submissionId, position, name, slipDocumentId });
      }
      await notifyOffice(tx, application, `${student.fullName} sent a request.`, { stage: "HOSPITAL", hospitalId });
    });
  } catch (error) {
    for (const slip of slips) if (slip) await storage.delete(slip.file.storageKey);
    throw error;
  }
}

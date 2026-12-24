import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { getDb } from "@/server/db";
import { applicationEvents, applications, documents, notifications, users } from "@/server/db/schema";
import { getUploads, readDocument, readUpload, saveUpload, submitApplication } from "@/server/student/service";
import { createUserForEachRole, failure, setUpTestDatabase } from "./test-database";

setUpTestDatabase();

let accounts: Awaited<ReturnType<typeof createUserForEachRole>>;
let dir: string;
const user = (role: string) => accounts.find((a) => a.role === role)!;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "insured-"));
  process.env.STORAGE_DIR = dir;
  accounts = await createUserForEachRole();
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
  delete process.env.STORAGE_DIR;
});

test("others cannot read a file, and a double submit creates one application", async () => {
  const student = user("STUDENT");
  const doc = await PDFDocument.create();
  doc.addPage();
  const bytes = await doc.save();
  await saveUpload(student.id, "FSU_LETTER", "letter.pdf", bytes);
  await saveUpload(student.id, "STUDENT_ID", "id.pdf", bytes);
  const uploads = await getUploads(student.id);
  const ids = {
    letter: uploads.find((u) => u.kind === "FSU_LETTER")!.id,
    idCard: uploads.find((u) => u.kind === "STUDENT_ID")!.id,
  };

  const [other] = await getDb().insert(users).values({
    role: "STUDENT", rollNumber: "OTHER", fullName: "Other", campus: "Pulchowk Campus", passwordHash: "x",
  }).returning();
  expect(await readUpload(other!.id, ids.letter)).toBeNull();

  const results = await Promise.allSettled([submitApplication(student, ids), submitApplication(student, ids)]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(await getDb().$count(applications)).toBe(1);
  expect(await getDb().$count(notifications, eq(notifications.userId, user("COLLEGE_ADMIN").id))).toBe(1);
  expect(await getDb().$count(applicationEvents)).toBe(4);

  const [file] = await getDb().select().from(documents).limit(1);
  expect(await readDocument(student, file!.id)).not.toBeNull();
  expect(await readDocument(user("COLLEGE_ADMIN"), file!.id)).not.toBeNull();
  for (const viewer of [other!, user("ACADEMIC_WING"), user("TU_ADMIN"), user("HOSPITAL")]) {
    expect(await readDocument(viewer, file!.id)).toBeNull();
  }
  expect(await failure(saveUpload(student.id, "STUDENT_ID", "id.pdf", bytes))).toContain("already submitted");
});
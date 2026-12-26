import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, asc, desc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import type { DocumentKind, Role } from "@/lib/domain";
import { stampPdf } from "@/lib/pdf/stamp";
import { getDb } from "@/server/db";
import { applicationEvents, applications, documents, notifications, stageSubmissions, users } from "@/server/db/schema";
import { decide, getReview, type Decision } from "@/server/review/service";
import { getUploads, readDocument, resubmit, saveUpload, submitApplication } from "@/server/student/service";
import { createUserForEachRole, failure, setUpTestDatabase } from "./test-database";

setUpTestDatabase();

type Account = Awaited<ReturnType<typeof createUserForEachRole>>[number];
const root = process.cwd();
let accounts: Account[];
let dir: string;
let student: Account;
let applicationId: string;
let counter = 0;
const user = (role: Role) => accounts.find((a) => a.role === role)!;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "insured-"));
  process.env.STORAGE_DIR = dir;
  accounts = await createUserForEachRole();
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
  delete process.env.STORAGE_DIR;
});

async function pdf() {
  const doc = await PDFDocument.create();
  doc.addPage([300 + ++counter, 400]);
  return doc.save();
}
async function submitLetter() {
  await saveUpload(student.id, "FSU_LETTER", "letter.pdf", await pdf());
  await saveUpload(student.id, "STUDENT_ID", "id.pdf", await pdf());
  const uploads = await getUploads(student.id);
  const id = (kind: string) => uploads.find((u) => u.kind === kind)!.id;
  return submitApplication(student, { letter: id("FSU_LETTER"), idCard: id("STUDENT_ID") });
}
beforeEach(async () => {
  const [row] = await getDb().insert(users).values({
    role: "STUDENT", rollNumber: `P${++counter}`, fullName: `Student ${counter}`, campus: "Pulchowk Campus", passwordHash: "x",
  }).returning();
  student = row!;
  applicationId = await submitLetter();
});

async function current() {
  const [application] = await getDb().select().from(applications).where(eq(applications.id, applicationId));
  const [row] = await getDb().select().from(stageSubmissions).where(and(
    eq(stageSubmissions.applicationId, applicationId), eq(stageSubmissions.stage, application!.currentStage),
  )).orderBy(desc(stageSubmissions.attempt)).limit(1);
  return row!;
}
const where = async () => {
  const row = await current();
  return `${row.stage} ${row.status} ${row.attempt}`;
};
/** Oldest first. */
const files = async (kind: DocumentKind) => getDb().select().from(documents)
  .where(and(eq(documents.applicationId, applicationId), eq(documents.kind, kind))).orderBy(asc(documents.createdAt));
const newest = async (kind: DocumentKind) => (await files(kind)).at(-1)!;
const contents = (key: string) => Bun.file(path.join(dir, key)).bytes();

const placement = { page: 0, x: 36, y: 50.5, w: 80 };
const signature = { image: await Bun.file("assets/stamp.png").bytes(), placement: { page: 0, x: 150, y: 60, w: 50 } };
const stamped = (sourceId: string, at = placement): Decision =>
  ({ type: "APPROVE", comment: "", file: null, stamp: { sourceId, placement: at } });
/** Campus Chief's stamp comes with a signature. */
const signedBy = (role: Role, decision: Decision, by: object | undefined = signature) =>
  (role === "CAMPUS_CHIEF" && "stamp" in decision && decision.stamp
    ? { ...decision, stamp: { ...decision.stamp, signature: by } } : decision) as Decision;
const scan = async (): Promise<Decision> => ({ type: "APPROVE", comment: "", file: { name: "scan.pdf", bytes: await pdf() } });
const act = async (role: Role, decision: Decision) => decide(user(role), (await current()).id, decision);
const stampAs = async (role: "COLLEGE_ADMIN" | "CAMPUS_CHIEF") =>
  act(role, signedBy(role, stamped((await newest(role === "COLLEGE_ADMIN" ? "FSU_LETTER" : "CAMPUS_LETTER")).id)));

const snapshot = async () => JSON.stringify([
  await current(), await getDb().$count(documents), await getDb().$count(applicationEvents),
  await getDb().$count(notifications), (await readdir(dir)).sort(),
]);
async function refused(run: () => Promise<unknown>, message: string) {
  const before = await snapshot();
  expect(await failure(run())).toContain(message);
  expect(await snapshot()).toBe(before);
}

test("both offices stamp: new files, untouched originals, and a record of how", async () => {
  for (const [role, input, output] of [
    ["COLLEGE_ADMIN", "FSU_LETTER", "STAMPED_FSU_LETTER"], ["CAMPUS_CHIEF", "CAMPUS_LETTER", "SIGNED_CAMPUS_LETTER"],
  ] as const) {
    const image = await Bun.file(role === "COLLEGE_ADMIN" ? "assets/stamp.png" : "assets/campus_stamp.png").bytes();
    const source = await newest(input);
    const before = new Uint8Array(await contents(source.storageKey));
    await stampAs(role);
    expect(await contents(source.storageKey)).toEqual(before);
    const result = await newest(output);
    const saved = await contents(result.storageKey);
    // Exactly what the browser previewed with the same input.
    expect(Buffer.from(saved)).toEqual(Buffer.from(await stampPdf(before, "application/pdf", image, placement,
      role === "CAMPUS_CHIEF" ? signature : undefined)));
    expect([result.sha256, result.sizeBytes, result.uploadedBy])
      .toEqual([createHash("sha256").update(saved).digest("hex"), saved.length, user(role).id]);
    const [event] = await getDb().select().from(applicationEvents).where(eq(applicationEvents.documentId, result.id));
    expect(event).toMatchObject({ type: "APPROVED", metadata: { method: "STAMP", placement } });
    expect((event!.metadata as { signaturePlacement?: object }).signaturePlacement)
      .toEqual(role === "CAMPUS_CHIEF" ? signature.placement : undefined);
    if (role === "COLLEGE_ADMIN") await act("ACADEMIC_WING", await scan());
  }
  expect(await where()).toBe("TU SUBMITTED 1");
  const [event] = await getDb().select().from(applicationEvents)
    .where(eq(applicationEvents.documentId, (await newest("CAMPUS_LETTER")).id));
  expect(event!.metadata).toEqual({ method: "MANUAL_UPLOAD", placement: null });
});

test("a scan still works for both offices and also goes to TU", async () => {
  for (const role of ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const) await act(role, await scan());
  const row = await current();
  expect(await where()).toBe("TU SUBMITTED 1");
  expect([row.attachedDocumentId, row.idCardDocumentId])
    .toEqual([(await newest("SIGNED_CAMPUS_LETTER")).id, (await newest("STUDENT_ID")).id]);
});

test("refusals save nothing", async () => {
  const letter = await newest("FSU_LETTER");
  const card = await newest("STUDENT_ID");
  await refused(() => act("COLLEGE_ADMIN", stamped(crypto.randomUUID())), "changed since you opened it");
  await refused(() => act("COLLEGE_ADMIN", stamped(card.id)), "changed since you opened it");
  await refused(() => act("COLLEGE_ADMIN", stamped(letter.id, { ...placement, x: 290 })), "completely on the page");
  await refused(() => act("COLLEGE_ADMIN", stamped(letter.id, { ...placement, page: 1 })), "does not exist");
  const both = { ...(await scan()), stamp: { sourceId: letter.id, placement } } as Decision;
  await refused(() => act("COLLEGE_ADMIN", both), "not both");
  await refused(() => act("ACADEMIC_WING", stamped(letter.id)), "Not found");
  await refused(async () => decide({ ...user("COLLEGE_ADMIN"), campus: "Another" }, (await current()).id, stamped(letter.id)), "Not found");

  await act("COLLEGE_ADMIN", stamped(letter.id));
  const result = await newest("STAMPED_FSU_LETTER");
  await refused(() => act("ACADEMIC_WING", stamped(result.id)), "does not stamp on screen");
});

test("Campus Chief cannot stamp without a valid signature, and Campus Admin cannot sign", async () => {
  const letter = await newest("FSU_LETTER");
  const withSignature = { type: "APPROVE", comment: "", file: null, stamp: { sourceId: letter.id, placement, signature } } as Decision;
  await refused(() => act("COLLEGE_ADMIN", withSignature), "does not sign on screen");
  await stampAs("COLLEGE_ADMIN");
  await act("ACADEMIC_WING", await scan());
  const decision = stamped((await newest("CAMPUS_LETTER")).id);
  await refused(() => act("CAMPUS_CHIEF", decision), "Upload your signature");
  const broken = signature.image.slice(0, 60);
  for (const image of [new Uint8Array(), new TextEncoder().encode("<svg/>"), broken])
    await refused(() => act("CAMPUS_CHIEF", signedBy("CAMPUS_CHIEF", decision, { ...signature, image })), "signature image is not valid");
  const outside = { ...signature, placement: { ...signature.placement, x: 5000 } };
  await refused(() => act("CAMPUS_CHIEF", signedBy("CAMPUS_CHIEF", decision, outside)), "The signature must be completely on the page");
  await stampAs("CAMPUS_CHIEF");
  expect(await where()).toBe("TU SUBMITTED 1");
});

test("a letter replaced after a revision cannot be stamped by its old id", async () => {
  const old = await newest("FSU_LETTER");
  await act("COLLEGE_ADMIN", { type: "RETURN", to: "STUDENT", comment: "Fix" });
  await submitLetter();
  await refused(() => act("COLLEGE_ADMIN", stamped(old.id)), "changed since you opened it");
  await stampAs("COLLEGE_ADMIN");
});

test("a missing stamp image or a damaged letter stops the stamp, not the scan", async () => {
  const letter = await newest("FSU_LETTER");
  process.chdir(dir);
  try {
    await refused(() => act("COLLEGE_ADMIN", stamped(letter.id)), "stamp image is missing");
  } finally {
    process.chdir(root);
  }
  await Bun.write(path.join(dir, letter.storageKey), "damaged");
  await refused(() => act("COLLEGE_ADMIN", stamped(letter.id)), "damaged");
  await act("COLLEGE_ADMIN", await scan());
  expect(await where()).toBe("ACADEMIC_WING SUBMITTED 1");
});

test("a double or simultaneous confirm saves once and leaves no file behind", async () => {
  for (const role of ["COLLEGE_ADMIN", "CAMPUS_CHIEF"] as const) {
    const { id } = await current();
    const source = await newest(role === "COLLEGE_ADMIN" ? "FSU_LETTER" : "CAMPUS_LETTER");
    const stored = (await readdir(dir)).length;
    const results = await Promise.allSettled(
      [stamped(source.id), stamped(source.id, { ...placement, x: 0 }), await scan()].map((d) => decide(user(role), id, signedBy(role, d))));
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await readdir(dir)).length).toBe(stored + 1);
    await refused(() => decide(user(role), id, stamped(source.id)), "no longer waiting");
    if (role === "COLLEGE_ADMIN") await act("ACADEMIC_WING", await scan());
  }
  expect((await files("SIGNED_CAMPUS_LETTER")).length).toBe(1);
});

test("the ID card reaches each office only when it is forwarded, and never a hospital or another campus", async () => {
  const card = await newest("STUDENT_ID");
  const readers = async () => {
    const roles: Role[] = [];
    for (const { role } of accounts) if (role !== "STUDENT" && await readDocument(user(role), card.id)) roles.push(role);
    return roles;
  };
  expect(await readers()).toEqual(["COLLEGE_ADMIN"]);
  await stampAs("COLLEGE_ADMIN");
  expect(await readers()).toEqual(["COLLEGE_ADMIN", "ACADEMIC_WING"]);
  await act("ACADEMIC_WING", await scan());
  expect(await readers()).toEqual(["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"]);
  await stampAs("CAMPUS_CHIEF");
  expect(await readers()).toEqual(["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF", "TU_ADMIN"]);
  for (const role of ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const)
    expect(await readDocument({ ...user(role), campus: "Another Campus" }, card.id)).toBeNull();
});

test("after returns, the next round carries new stamped files and the current ID card", async () => {
  await stampAs("COLLEGE_ADMIN");
  await act("ACADEMIC_WING", await scan());
  await act("CAMPUS_CHIEF", { type: "RETURN", to: "STUDENT", comment: "Wrong card" });
  await submitLetter();
  const [oldCard, newCard] = await files("STUDENT_ID");
  await stampAs("COLLEGE_ADMIN");
  await act("ACADEMIC_WING", await scan());
  expect((await current()).idCardDocumentId).toBe(newCard!.id);

  // A rejection by Campus Chief: the student replies, and the card is attached again.
  await act("CAMPUS_CHIEF", { type: "REJECT", comment: "Who is this?" });
  await resubmit(student, "Me");
  expect(await where()).toBe("CAMPUS_CHIEF SUBMITTED 3");
  expect((await current()).idCardDocumentId).toBe(newCard!.id);
  await stampAs("CAMPUS_CHIEF");

  await act("TU_ADMIN", { type: "RETURN", to: "ACADEMIC_WING", comment: "Wrong name" });
  await act("ACADEMIC_WING", await scan());
  await stampAs("CAMPUS_CHIEF");
  expect(await where()).toBe("TU SUBMITTED 2");
  const signed = await files("SIGNED_CAMPUS_LETTER");
  expect(signed.length).toBe(2);
  const row = await current();
  expect([row.attachedDocumentId, row.idCardDocumentId]).toEqual([signed[1]!.id, newCard!.id]);

  expect(await readDocument(user("TU_ADMIN"), oldCard!.id)).toBeNull();
  const chief = (await getReview(user("CAMPUS_CHIEF"), applicationId))!;
  expect(chief.files.filter((f) => f.kind !== "CAMPUS_LETTER").map((f) => [f.id, f.current])).toEqual([
    [signed[1]!.id, true], [signed[0]!.id, false], [newCard!.id, true], [oldCard!.id, false],
  ]);
  await act("TU_ADMIN", await scan());
  expect(await where()).toBe("HOSPITAL DRAFT 1");
});

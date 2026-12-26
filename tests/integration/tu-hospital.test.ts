import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, asc, desc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import type { DocumentKind, Role } from "@/lib/domain";
import { getDb } from "@/server/db";
import {
  applicationEvents, applications, documents, hospitals, notifications, requestedTests, stageSubmissions, users,
} from "@/server/db/schema";
import { getQueue } from "@/server/queries";
import { getActiveHospitals, submitRequest } from "@/server/request/service";
import { decide, getReview, type Decision } from "@/server/review/service";
import {
  canEdit, getDashboard, getUploads, readDocument, resubmit, saveUpload, submitApplication, submitToTu,
} from "@/server/student/service";
import { createUserForEachRole, failure, setUpTestDatabase } from "./test-database";

setUpTestDatabase();

type Account = Awaited<ReturnType<typeof createUserForEachRole>>[number];
let accounts: Account[];
let otherHospital: Account;
let dir: string;
let student: Account;
let applicationId: string;
let counter = 0;
const user = (role: Role) => accounts.find((a) => a.role === role)!;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "insured-"));
  process.env.STORAGE_DIR = dir;
  accounts = await createUserForEachRole();
  const [hospital] = await getDb().insert(hospitals).values({ name: "Other Hospital" }).returning();
  const [desk] = await getDb().insert(users).values({
    role: "HOSPITAL", username: "other.desk", fullName: "Other Desk", hospitalId: hospital!.id, passwordHash: "x",
  }).returning();
  otherHospital = desk!;
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
  delete process.env.STORAGE_DIR;
});

/** A different valid PDF every time. */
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

const app = async () => (await getDb().select().from(applications).where(eq(applications.id, applicationId)))[0]!;
/** The newest attempt at the current stage. */
async function current() {
  const [row] = await getDb().select().from(stageSubmissions).where(and(
    eq(stageSubmissions.applicationId, applicationId), eq(stageSubmissions.stage, (await app()).currentStage),
  )).orderBy(desc(stageSubmissions.attempt)).limit(1);
  return row!;
}
const where = async () => {
  const row = await current();
  return `${row.stage} ${row.status} ${row.attempt}`;
};
const approval = async (): Promise<Decision> =>
  ({ type: "APPROVE", comment: "", file: { name: "scan.pdf", bytes: await pdf() } });
const act = async (who: Account, decision: Decision) => decide(who, (await current()).id, decision);
const approve = async (role: Role) => act(user(role), await approval());
const reject = (role: Role) => act(user(role), { type: "REJECT", comment: "Rejected because" });
const revise = (role: Role) => act(user(role), { type: "RETURN", to: "STUDENT", comment: "Please correct" });

const files = async (kind?: DocumentKind) => (await getDb().select().from(documents)
  .where(eq(documents.applicationId, applicationId)).orderBy(asc(documents.createdAt)))
  .filter((row) => !kind || row.kind === kind);
const events = () => getDb().select().from(applicationEvents)
  .where(eq(applicationEvents.applicationId, applicationId)).orderBy(asc(applicationEvents.id));
const messages = async (who: Account) => (await getDb().select().from(notifications)
  .where(and(eq(notifications.userId, who.id), eq(notifications.applicationId, applicationId)))
  .orderBy(asc(notifications.createdAt))).map((n) => n.message);
const pending = async (who: Account) => (await getQueue(who)).some((row) => row.applicationId === applicationId);
const reads = async (who: Account, kind: DocumentKind) => {
  const all = await files(kind);
  const seen = [];
  for (const file of all) if (await readDocument(who, file.id)) seen.push(all.indexOf(file) + 1);
  return seen;
};

type Request = Parameters<typeof submitRequest>[1];
const request = (over: Partial<Request> = {}) => submitRequest(student, {
  hospitalId: user("HOSPITAL").hospitalId!, note: "", tests: [{ name: "Blood sugar" }], ...over,
});
const slip = async () => ({ name: "slip.pdf", bytes: await pdf() });

/** Everything a refused step must leave alone. */
const snapshot = async () => JSON.stringify([
  await app(), await current(), await files(), await events(),
  await getDb().$count(notifications), await getDb().$count(requestedTests), (await readdir(dir)).length,
]);
async function refused(run: () => Promise<unknown>, message: string) {
  const before = await snapshot();
  expect(await failure(run())).toContain(message);
  expect(await snapshot()).toBe(before);
}

async function toTu() {
  for (const role of ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const) await approve(role);
}
/** As applications were left before Campus Chief's approval went to TU by itself. */
async function toOldTuDraft() {
  await toTu();
  await getDb().update(stageSubmissions)
    .set({ status: "DRAFT", submittedAt: null, attachedDocumentId: null, idCardDocumentId: null })
    .where(eq(stageSubmissions.id, (await current()).id));
}
async function toHospitalDraft() {
  await toTu();
  await approve("TU_ADMIN");
}

beforeEach(async () => {
  const [row] = await getDb().insert(users).values({
    role: "STUDENT", rollNumber: `T${++counter}`, fullName: `Student ${counter}`,
    campus: "Pulchowk Campus", passwordHash: "x",
  }).returning();
  student = row!;
  applicationId = await submitLetter();
});

test("all five stages, from the letter to the slip, and then a new application", async () => {
  await approve("COLLEGE_ADMIN");
  await approve("ACADEMIC_WING");
  expect((await current()).idCardDocumentId).toBe((await files("STUDENT_ID"))[0]!.id);
  expect(await reads(user("TU_ADMIN"), "STUDENT_ID")).toEqual([]);
  await approve("CAMPUS_CHIEF");
  expect(await where()).toBe("TU SUBMITTED 1");
  const atTu = await current();
  expect(atTu.attachedDocumentId).toBe((await files("SIGNED_CAMPUS_LETTER"))[0]!.id);
  expect(atTu.idCardDocumentId).toBe((await files("STUDENT_ID"))[0]!.id);
  expect(atTu.submittedAt).not.toBeNull();
  expect(await pending(user("TU_ADMIN"))).toBe(true);
  expect((await messages(user("TU_ADMIN"))).length).toBe(1);
  expect(await reads(user("TU_ADMIN"), "SIGNED_CAMPUS_LETTER")).toEqual([1]);
  expect(await reads(user("TU_ADMIN"), "STUDENT_ID")).toEqual([1]);
  // Nothing is left for the student to send.
  await refused(() => submitToTu(student), "cannot be submitted");

  await approve("TU_ADMIN");
  expect(await where()).toBe("HOSPITAL DRAFT 1");
  expect(await reads(student, "TU_LETTER")).toEqual([1]);
  expect((await messages(student)).at(-1)).toContain("TU letter is ready to download");

  await request({ tests: [{ name: "Blood sugar", slip: await slip() }, { name: "Chest X-ray" }] });
  const sent = await current();
  expect([sent.status, sent.hospitalId]).toEqual(["SUBMITTED", user("HOSPITAL").hospitalId]);
  expect(sent.attachedDocumentId).toBe((await files("TU_LETTER"))[0]!.id);
  const review = (await getReview(user("HOSPITAL"), applicationId))!;
  expect(review.waiting).toBe(true);
  expect(review.request!.tests.map((t) => [t.name, t.slip?.originalName ?? null])).toEqual([
    ["Blood sugar", "slip.pdf"], ["Chest X-ray", null],
  ]);
  expect(review.files.map((f) => f.kind).sort()).toEqual(["DOCTOR_SLIP", "TU_LETTER"]);

  await approve("HOSPITAL");
  const done = await app();
  expect([done.status, done.completedAt !== null]).toEqual(["COMPLETED", true]);
  expect(await reads(student, "APPROVAL_SLIP")).toEqual([1]);
  expect((await messages(student)).at(-1)).toContain("approval slip is ready to download");

  // Nothing can be submitted to it any more.
  await refused(() => submitToTu(student), "cannot be submitted");
  await refused(() => resubmit(student, "again"), "cannot be submitted");
  await refused(() => request(), "cannot be submitted");

  const old = applicationId;
  expect(await canEdit(student.id)).toBe(true);
  applicationId = await submitLetter();
  expect(applicationId).not.toBe(old);
  const latest = (await getDashboard(student))!;
  expect([latest.application.id, latest.applications.map((a) => a.id)]).toEqual([applicationId, [applicationId, old]]);
  const earlier = (await getDashboard(student, old))!;
  expect(earlier.request!.tests.length).toBe(2);
  const slipFile = earlier.files.find((f) => f.kind === "APPROVAL_SLIP")!;
  expect(slipFile.current).toBe(true);
  expect(await readDocument(student, slipFile.id)).not.toBeNull();
  expect(await getDashboard(user("STUDENT"), old)).toBeNull();
});

describe("TU", () => {
  beforeEach(toTu);

  for (const [name, refuse, status] of [
    ["rejection", reject, "REJECTED"], ["revision", revise, "REVISION_REQUIRED"],
  ] as const) {
    test(`${name}: the student replies and TU gets the same letter again`, async () => {
      await refuse("TU_ADMIN");
      expect(await where()).toBe(`TU ${status} 1`);
      expect(await canEdit(student.id)).toBe(false);
      await refused(() => submitToTu(student), "cannot be submitted");
      await resubmit(student, "Checked with the campus");
      expect(await where()).toBe("TU SUBMITTED 2");
      expect((await current()).attachedDocumentId).toBe((await files("SIGNED_CAMPUS_LETTER"))[0]!.id);
      expect((await current()).idCardDocumentId).toBe((await files("STUDENT_ID"))[0]!.id);
      expect((await getReview(user("TU_ADMIN"), applicationId))!.history[0]!.comment).toBe("Checked with the campus");
      await approve("TU_ADMIN");
      expect(await where()).toBe("HOSPITAL DRAFT 1");
    });
  }

  test("a faulty letter goes back to Academic Wing, and only the new one reaches TU", async () => {
    await act(user("TU_ADMIN"), { type: "RETURN", to: "ACADEMIC_WING", comment: "Wrong name" });
    expect(await where()).toBe("ACADEMIC_WING REVISION_REQUIRED 1");
    expect((await messages(user("ACADEMIC_WING"))).at(-1)).toContain("TU returned the letter");
    expect((await messages(student)).at(-1)).toContain("returned your campus letter to Academic Wing");
    // The withdrawn letter cannot be sent again.
    await refused(() => submitToTu(student), "cannot be submitted");
    await approve("ACADEMIC_WING");
    expect(await reads(user("TU_ADMIN"), "SIGNED_CAMPUS_LETTER")).toEqual([1]);
    await approve("CAMPUS_CHIEF");
    expect(await where()).toBe("TU SUBMITTED 2");
    expect((await getReview(user("TU_ADMIN"), applicationId))!.files.map((f) => [f.kind, f.current])).toEqual([
      ["SIGNED_CAMPUS_LETTER", true], ["SIGNED_CAMPUS_LETTER", false], ["STUDENT_ID", true],
    ]);
    expect((await current()).attachedDocumentId).toBe((await files("SIGNED_CAMPUS_LETTER"))[1]!.id);
    expect(await reads(user("TU_ADMIN"), "SIGNED_CAMPUS_LETTER")).toEqual([1, 2]);
    await approve("TU_ADMIN");
    expect((await app()).currentStage).toBe("HOSPITAL");
  });

  test("a double submit creates one submission", async () => {
    await reject("TU_ADMIN");
    const results = await Promise.allSettled([resubmit(student, "a"), resubmit(student, "b")]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await where()).toBe("TU SUBMITTED 2");
  });

  test("the hospital cannot be reached before TU approves", async () => {
    await refused(() => request({ tests: [{ name: "X-ray", slip: { name: "s.pdf", bytes: new Uint8Array([1]) } }] }), "cannot be submitted");
    await reject("TU_ADMIN");
    await refused(() => request(), "cannot be submitted");
    expect(await pending(user("HOSPITAL"))).toBe(false);
    const decision = await approval();
    await refused(() => act(user("HOSPITAL"), decision), "Not found");
  });
});

test("TU cannot be skipped or approached before the letter is signed", async () => {
  await refused(() => submitToTu(student), "cannot be submitted");
  await approve("COLLEGE_ADMIN");
  await refused(() => submitToTu(student), "cannot be submitted");
  await approve("ACADEMIC_WING");
  const decision = await approval();
  await refused(() => act(user("TU_ADMIN"), decision), "Not found");
  await approve("CAMPUS_CHIEF");
  await refused(() => request(), "cannot be submitted");
});

test("an application left as a draft at TU can still be submitted by the student", async () => {
  await toOldTuDraft();
  expect(await pending(user("TU_ADMIN"))).toBe(false);
  expect(await reads(user("TU_ADMIN"), "STUDENT_ID")).toEqual([]);
  await submitToTu(student);
  expect(await where()).toBe("TU SUBMITTED 1");
  expect(await reads(user("TU_ADMIN"), "SIGNED_CAMPUS_LETTER")).toEqual([1]);
  expect(await reads(user("TU_ADMIN"), "STUDENT_ID")).toEqual([1]);
  await approve("TU_ADMIN");
  expect(await where()).toBe("HOSPITAL DRAFT 1");
});

test("a damaged letter is not sent", async () => {
  await toTu();
  await reject("TU_ADMIN");
  const [signed] = await files("SIGNED_CAMPUS_LETTER");
  await Bun.write(path.join(dir, signed!.storageKey), "damaged");
  await refused(() => resubmit(student, "Checked"), "damaged");
});

test("a damaged or missing ID card is not forwarded", async () => {
  await approve("COLLEGE_ADMIN");
  const [card] = await files("STUDENT_ID");
  await Bun.write(path.join(dir, card!.storageKey), "damaged");
  const decision = await approval();
  await refused(() => act(user("ACADEMIC_WING"), decision), "ID card is missing or damaged");
  await rm(path.join(dir, card!.storageKey));
  await refused(() => act(user("ACADEMIC_WING"), decision), "ID card is missing or damaged");
});

describe("Hospital", () => {
  beforeEach(toHospitalDraft);

  test("only active hospitals can be chosen", async () => {
    const [closed] = await getDb().insert(hospitals)
      .values({ name: `Closed ${counter}`, isActive: false }).returning();
    expect((await getActiveHospitals()).map((h) => h.name)).toEqual(["Other Hospital", "Test Hospital"]);
    await refused(() => request({ hospitalId: closed!.id }), "Choose a hospital");
    await refused(() => request({ hospitalId: crypto.randomUUID() }), "Choose a hospital");
  });

  test("a bad slip or a slip of someone else refuses the whole request", async () => {
    const good = await slip();
    const bad = { name: "slip.pdf", bytes: new TextEncoder().encode("not a pdf") };
    await refused(() => request({ tests: [{ name: "A", slip: good }, { name: "B", slip: bad }] }), "Only PDF");
    const [letter] = await files("TU_LETTER");
    await refused(() => request({ tests: [{ name: "A", slip: good }, { name: "B", keepSlipId: letter!.id }] }), "slip");
    await refused(() => request({ tests: [{ name: "A", keepSlipId: crypto.randomUUID() }] }), "slip");
  });

  for (const [name, refuse, status] of [
    ["rejection", reject, "REJECTED"], ["revision", revise, "REVISION_REQUIRED"],
  ] as const) {
    test(`${name}: the student corrects the tests, keeps a slip and sends again`, async () => {
      await request({ tests: [{ name: "A", slip: await slip() }, { name: "B", slip: await slip() }] });
      await refuse("HOSPITAL");
      expect(await where()).toBe(`HOSPITAL ${status} 1`);
      const [kept] = await files("DOCTOR_SLIP");
      await request({ note: "Corrected", tests: [{ name: "A", keepSlipId: kept!.id }, { name: "C" }] });
      expect(await where()).toBe("HOSPITAL SUBMITTED 2");

      const review = (await getReview(user("HOSPITAL"), applicationId))!;
      expect(review.request!.tests.map((t) => [t.name, t.slip?.id ?? null])).toEqual([["A", kept!.id], ["C", null]]);
      expect(review.history[0]!.comment).toBe("Corrected");
      const slips = review.files.filter((f) => f.kind === "DOCTOR_SLIP");
      expect(slips.map((f) => [f.id === kept!.id, f.current]).sort()).toEqual([[false, false], [true, true]]);
      expect(await getDb().$count(requestedTests, eq(requestedTests.name, "B"))).toBeGreaterThan(0);
      await approve("HOSPITAL");
      expect((await app()).status).toBe("COMPLETED");
    });
  }

  test("a hospital cannot send anything back to an office", async () => {
    await request();
    await refused(() => act(user("HOSPITAL"), { type: "RETURN", to: "ACADEMIC_WING", comment: "x" }), "cannot return");
  });

  test("another hospital sees and decides nothing", async () => {
    await request({ tests: [{ name: "A", slip: await slip() }] });
    expect(await pending(user("HOSPITAL"))).toBe(true);
    expect(await pending(otherHospital)).toBe(false);
    expect(await getReview(otherHospital, applicationId)).toBeNull();
    for (const file of await files()) expect(await readDocument(otherHospital, file.id)).toBeNull();
    expect(await messages(otherHospital)).toEqual([]);
    const decision = await approval();
    await refused(() => act(otherHospital, decision), "Not found");
  });

  test("after a move to another hospital, each one sees only its own request", async () => {
    await request({ tests: [{ name: "First", slip: await slip() }] });
    await reject("HOSPITAL");
    await request({ hospitalId: otherHospital.hospitalId!, tests: [{ name: "Second", slip: await slip() }] });
    await act(otherHospital, await approval());

    const first = (await getReview(user("HOSPITAL"), applicationId))!;
    expect(first.submission.attempt).toBe(1);
    expect(first.waiting).toBe(false);
    expect(first.request!.tests.map((t) => t.name)).toEqual(["First"]);
    expect(first.history.map((e) => e.type)).toEqual(["REJECTED", "UPLOADED", "SUBMITTED"]);
    const second = (await getReview(otherHospital, applicationId))!;
    expect(second.request!.tests.map((t) => t.name)).toEqual(["Second"]);
    expect(second.history.map((e) => e.type)).toEqual(["APPROVED", "UPLOADED", "SUBMITTED"]);
    expect(await reads(user("HOSPITAL"), "DOCTOR_SLIP")).toEqual([1]);
    expect(await reads(otherHospital, "DOCTOR_SLIP")).toEqual([2]);
    expect(await reads(user("HOSPITAL"), "APPROVAL_SLIP")).toEqual([]);
    expect(await reads(otherHospital, "APPROVAL_SLIP")).toEqual([1]);
  });

  test("TU and the campus cannot read the medical request", async () => {
    await request({ tests: [{ name: "Blood sugar", slip: await slip() }] });
    const decision = await approval();
    for (const role of ["TU_ADMIN", "COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const) {
      expect(await reads(user(role), "DOCTOR_SLIP")).toEqual([]);
      const review = (await getReview(user(role), applicationId))!;
      expect(review.request).toBeNull();
      expect(review.history.some((e) => e.stage === "HOSPITAL")).toBe(false);
      await refused(() => act(user(role), decision), "no longer waiting");
    }
  });

  test("notifications name no test, file, comment or hospital", async () => {
    await request({ note: "Private note", tests: [{ name: "Blood sugar", slip: await slip() }] });
    await revise("HOSPITAL");
    await request();
    await reject("HOSPITAL");
    await request();
    await approve("HOSPITAL");
    const all = [...(await messages(user("HOSPITAL"))), ...(await messages(student))].join("\n");
    expect((await messages(user("HOSPITAL"))).length).toBe(3);
    expect(all).not.toMatch(/blood|sugar|slip\.pdf|private note|test hospital|please correct|rejected because/i);
  });

  test("two sends at once: one request, and the loser's files are removed", async () => {
    const stored = (await readdir(dir)).length;
    const send = async () => request({ tests: [{ name: "A", slip: await slip() }] });
    const results = await Promise.allSettled([send(), send(), send()]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect((await readdir(dir)).length).toBe(stored + 1);
    expect((await files("DOCTOR_SLIP")).length).toBe(1);
  });
});

test("every read is recorded, and kept out of the visible history", async () => {
  await toHospitalDraft();
  await request({ tests: [{ name: "A", slip: await slip() }] });
  const [file] = await files("DOCTOR_SLIP");
  const desk = user("HOSPITAL");
  await readDocument(desk, file!.id);
  await readDocument(desk, file!.id, "download");
  await readDocument(user("TU_ADMIN"), file!.id);
  const recorded = (await events()).filter((e) => e.type === "DOWNLOADED");
  expect(recorded.map((e) => [e.actorId, e.documentId, e.metadata])).toEqual([
    [desk.id, file!.id, { purpose: "preview" }], [desk.id, file!.id, { purpose: "download" }],
  ]);
  expect((await getDashboard(student))!.history.some((e) => e.type === "DOWNLOADED")).toBe(false);
  expect((await getReview(desk, applicationId))!.history.some((e) => e.type === "DOWNLOADED")).toBe(false);
});

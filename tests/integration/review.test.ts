import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { asc, desc, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import type { DocumentKind, Role } from "@/lib/domain";
import type { QueueFilter } from "@/lib/review";
import { EMPTY_LETTER } from "@/lib/letter";
import { getDb } from "@/server/db";
import { applicationEvents, applications, documents, notifications, stageSubmissions, users } from "@/server/db/schema";
import { getQueue } from "@/server/queries";
import { decide, getReview, type Decision } from "@/server/review/service";
import {
  canEdit, getDashboard, getDraft, getUploads, readDocument, resubmit, saveDraft, saveUpload, submitApplication,
} from "@/server/student/service";
import { createUserForEachRole, failure, setUpTestDatabase } from "./test-database";

setUpTestDatabase();

type Account = Awaited<ReturnType<typeof createUserForEachRole>>[number];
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

/** A different valid PDF every time. */
async function pdf() {
  const doc = await PDFDocument.create();
  doc.addPage([300 + ++counter, 400]);
  return doc.save();
}
async function submitLetter(who: Account) {
  await saveUpload(who.id, "FSU_LETTER", "letter.pdf", await pdf());
  await saveUpload(who.id, "STUDENT_ID", "id.pdf", await pdf());
  const uploads = await getUploads(who.id);
  const id = (kind: string) => uploads.find((u) => u.kind === kind)!.id;
  return submitApplication(who, { letter: id("FSU_LETTER"), idCard: id("STUDENT_ID") });
}
async function newStudent() {
  const [row] = await getDb().insert(users).values({
    role: "STUDENT", rollNumber: `S${++counter}`, fullName: `Student ${counter}`,
    campus: "Pulchowk Campus", passwordHash: "x",
  }).returning();
  return row!;
}

beforeEach(async () => {
  student = await newStudent();
  applicationId = await submitLetter(student);
});

const app = async () => (await getDb().select().from(applications).where(eq(applications.id, applicationId)))[0]!;
/** The newest attempt at the current stage. */
async function current() {
  const { currentStage } = await app();
  const rows = await getDb().select().from(stageSubmissions)
    .where(eq(stageSubmissions.applicationId, applicationId)).orderBy(desc(stageSubmissions.attempt));
  return rows.find((row) => row.stage === currentStage)!;
}
const where = async () => {
  const row = await current();
  return `${row.stage} ${row.status} ${row.attempt}`;
};
const approval = async (comment = ""): Promise<Decision> =>
  ({ type: "APPROVE", comment, file: { name: "scan.pdf", bytes: await pdf() } });
const act = async (role: Role, decision: Decision) => decide(user(role), (await current()).id, decision);
const approve = async (role: Role) => act(role, await approval());
const reject = (role: Role) => act(role, { type: "REJECT", comment: "Rejected because" });
const revise = (role: Role) => act(role, { type: "RETURN", to: "STUDENT", comment: "Fix the date" });
const toWing = (role: Role) => act(role, { type: "RETURN", to: "ACADEMIC_WING", comment: "Wrong name" });

const files = (kind?: DocumentKind) => getDb().select().from(documents)
  .where(eq(documents.applicationId, applicationId)).orderBy(asc(documents.createdAt))
  .then((rows) => rows.filter((row) => !kind || row.kind === kind));
/** Without the record of who opened which file. */
const events = async () => (await getDb().select().from(applicationEvents)
  .where(eq(applicationEvents.applicationId, applicationId)).orderBy(asc(applicationEvents.id)))
  .filter((event) => event.type !== "DOWNLOADED");
const contents = async (who: Account, id: string) =>
  new Uint8Array(await new Response((await readDocument(who, id))!.body).arrayBuffer());
const messages = async (who: Account) => (await getDb().select().from(notifications)
  .where(eq(notifications.userId, who.id)).orderBy(asc(notifications.createdAt)))
  .filter((n) => n.applicationId === applicationId).map((n) => n.message);
const listed = async (role: Role, filter: QueueFilter) =>
  (await getQueue(user(role), filter)).some((row) => row.applicationId === applicationId);

/** Everything a refused decision must leave alone. */
const snapshot = async () => JSON.stringify([
  await app(), await current(), await files(), await events(),
  await getDb().$count(notifications), (await readdir(dir)).length,
]);
async function refused(run: () => Promise<unknown>, message: string) {
  const before = await snapshot();
  expect(await failure(run())).toContain(message);
  expect(await snapshot()).toBe(before);
}

describe("the whole route", () => {
  test("three approvals deliver the signed letter to the student and to TU", async () => {
    await approve("COLLEGE_ADMIN");
    expect(await where()).toBe("ACADEMIC_WING SUBMITTED 1");
    expect((await messages(user("ACADEMIC_WING"))).length).toBe(1);

    await approve("ACADEMIC_WING");
    expect(await where()).toBe("CAMPUS_CHIEF SUBMITTED 1");
    const [unsigned] = await files("CAMPUS_LETTER");
    expect(await readDocument(user("CAMPUS_CHIEF"), unsigned!.id)).not.toBeNull();
    expect(await readDocument(student, unsigned!.id)).toBeNull();

    await approve("CAMPUS_CHIEF");
    expect(await where()).toBe("TU SUBMITTED 1");
    expect((await messages(user("TU_ADMIN"))).length).toBe(1);
    const [signed] = await files("SIGNED_CAMPUS_LETTER");
    expect((await contents(student, signed!.id)).length).toBe(signed!.sizeBytes);
    // Still hidden after signing.
    expect(await readDocument(student, unsigned!.id)).toBeNull();
    expect((await getDashboard(student))!.files.map((f) => [f.kind, f.current]).sort()).toEqual([
      ["FSU_LETTER", true], ["SIGNED_CAMPUS_LETTER", true], ["STAMPED_FSU_LETTER", true], ["STUDENT_ID", true],
    ]);

    expect((await events()).map((e) => `${e.type} ${e.stage}`)).toEqual([
      "CREATED COLLEGE_ADMIN", "UPLOADED COLLEGE_ADMIN", "UPLOADED COLLEGE_ADMIN", "SUBMITTED COLLEGE_ADMIN",
      "APPROVED COLLEGE_ADMIN", "APPROVED ACADEMIC_WING", "APPROVED CAMPUS_CHIEF",
    ]);
    const student_ = await messages(student);
    expect(student_.length).toBe(3);
    expect(student_[2]).toContain("now with TU, with your ID card");
    for (const role of ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const) {
      expect([role, await listed(role, "approved"), await listed(role, "pending")]).toEqual([role, true, false]);
    }
  });
});

test("a draft from before signatures were uploaded opens without its drawing", async () => {
  const other = await newStudent();
  const old = { ...EMPTY_LETTER, reason: "नमस्ते", signature: [[[1, 2], [3, 4]]] as unknown as string };
  await saveDraft(other.id, old, 0);
  expect((await getDraft(other.id)).fields).toEqual({ ...old, signature: "" });
});

describe("rejection", () => {
  test("Campus Admin: the student corrects the saved draft and submits a new attempt", async () => {
    const other = await newStudent();
    await saveDraft(other.id, { ...EMPTY_LETTER, reason: "नमस्ते", signature: "data:image/png;base64,AAAA" }, 0);
    applicationId = await submitLetter(other);
    const before = await files();
    await reject("COLLEGE_ADMIN");
    expect(await where()).toBe("COLLEGE_ADMIN REJECTED 1");
    expect(await listed("COLLEGE_ADMIN", "rejected")).toBe(true);
    expect((await getDashboard(other))!.history[0]).toMatchObject({ type: "REJECTED", comment: "Rejected because" });

    expect(await canEdit(other.id)).toBe(true);
    const draft = await getDraft(other.id);
    expect(draft.fields).toEqual({ ...EMPTY_LETTER, reason: "नमस्ते", signature: "data:image/png;base64,AAAA" });
    await saveDraft(other.id, draft.fields!, draft.revision);
    await submitLetter(other);
    expect(await where()).toBe("COLLEGE_ADMIN SUBMITTED 2");
    expect(await listed("COLLEGE_ADMIN", "rejected")).toBe(false);

    const after = await files();
    expect(after.slice(0, before.length)).toEqual(before);
    expect((await getDashboard(other))!.files.map((f) => f.current)).toEqual([true, true, false, false]);
  });

  for (const role of ["ACADEMIC_WING", "CAMPUS_CHIEF"] as const) {
    test(`${role}: the student replies and the same office gets it again`, async () => {
      await approve("COLLEGE_ADMIN");
      if (role === "CAMPUS_CHIEF") await approve("ACADEMIC_WING");
      await reject(role);
      expect(await where()).toBe(`${role} REJECTED 1`);
      expect(await canEdit(student.id)).toBe(false);

      const results = await Promise.allSettled([resubmit(student, "Checked"), resubmit(student, "Checked")]);
      expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(await where()).toBe(`${role} SUBMITTED 2`);
      expect((await getReview(user(role), applicationId))!.history[0]!.comment).toBe("Checked");
      await approve(role);
      expect((await app()).currentStage).toBe(role === "ACADEMIC_WING" ? "CAMPUS_CHIEF" : "TU");
    });
  }
});

describe("returns", () => {
  test("every office can ask the student for a revision, which restarts at Campus Admin", async () => {
    const route = ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const;
    for (const [i, role] of route.entries()) {
      for (const earlier of route.slice(0, i)) await approve(earlier);
      await revise(role);
      const row = await current();
      expect([row.stage, row.status]).toEqual(["COLLEGE_ADMIN", "REVISION_REQUIRED"]);
      expect(await canEdit(student.id)).toBe(true);
      expect(await listed(role, "revision")).toBe(true);
      expect((await getReview(user("COLLEGE_ADMIN"), applicationId))!.history[0]!.comment).toBe("Fix the date");
      await submitLetter(student);
      expect(await where()).toBe(`COLLEGE_ADMIN SUBMITTED ${i + 2}`);
    }
    for (const role of route) await approve(role);
    expect((await app()).currentStage).toBe("TU");
    // Nothing was overwritten: every file is still there and readable.
    const all = await files();
    expect(all.filter((f) => f.kind === "FSU_LETTER").length).toBe(4);
    expect(new Set(all.map((f) => f.storageKey)).size).toBe(all.length);
    for (const file of all.filter((f) => f.kind === "STAMPED_FSU_LETTER"))
      expect(await readDocument(student, file.id)).not.toBeNull();
  });

  test("Campus Chief returns to Academic Wing, which may redo, reject or return it", async () => {
    await approve("COLLEGE_ADMIN");
    await approve("ACADEMIC_WING");
    await toWing("CAMPUS_CHIEF");
    expect(await where()).toBe("ACADEMIC_WING REVISION_REQUIRED 1");
    expect(await listed("ACADEMIC_WING", "pending")).toBe(true);
    expect(await canEdit(student.id)).toBe(false);
    expect(await failure(resubmit(student, "x"))).toContain("cannot be submitted");
    expect((await messages(user("ACADEMIC_WING"))).at(-1)).toContain("Campus Chief returned");
    const review = (await getReview(user("ACADEMIC_WING"), applicationId))!;
    expect(review.waiting).toBe(true);
    expect(review.history[0]!.comment).toBe("Wrong name");
    expect(review.files.find((f) => f.kind === "CAMPUS_LETTER")!.current).toBe(false);

    await approve("ACADEMIC_WING");
    expect(await where()).toBe("CAMPUS_CHIEF SUBMITTED 2");
    const letters = await files("CAMPUS_LETTER");
    expect(letters.length).toBe(2);
    expect(letters[0]!.submissionId).not.toBe(letters[1]!.submissionId);

    await toWing("CAMPUS_CHIEF");
    await reject("ACADEMIC_WING");
    expect(await where()).toBe("ACADEMIC_WING REJECTED 2");
    await resubmit(student, "Please look again");
    await approve("ACADEMIC_WING");
    await toWing("CAMPUS_CHIEF");
    await revise("ACADEMIC_WING");
    expect(await where()).toBe("COLLEGE_ADMIN REVISION_REQUIRED 1");
  });
});

describe("refusals change nothing", () => {
  test("no file, no comment, a broken file, the downloaded file, or an impossible return", async () => {
    await refused(() => act("COLLEGE_ADMIN", { type: "APPROVE", comment: "", file: null }), "Upload the scanned file");
    await refused(() => act("COLLEGE_ADMIN", { type: "REJECT", comment: "  " }), "Write a comment");
    await refused(() => act("COLLEGE_ADMIN", { type: "RETURN", to: "STUDENT", comment: "" }), "Write a comment");
    await refused(() => act("COLLEGE_ADMIN", { type: "REJECT", comment: "x".repeat(1001) }), "1000 characters");
    await refused(() => toWing("COLLEGE_ADMIN"), "cannot return");
    const bytes = new TextEncoder().encode("not a pdf");
    await refused(() => act("COLLEGE_ADMIN", { type: "APPROVE", comment: "", file: { name: "a.pdf", bytes } }), "Only PDF");
    const [letter] = await files("FSU_LETTER");
    const same = await contents(user("COLLEGE_ADMIN"), letter!.id);
    await refused(
      () => act("COLLEGE_ADMIN", { type: "APPROVE", comment: "", file: { name: "a.pdf", bytes: same } }),
      "the file you downloaded",
    );
  });

  test("wrong role, wrong campus and skipped stages", async () => {
    const decision = await approval();
    for (const role of ["STUDENT", "ACADEMIC_WING", "CAMPUS_CHIEF", "TU_ADMIN", "HOSPITAL"] as const)
      await refused(() => act(role, decision), "Not found");
    // The owner may view it, but never decide.
    await refused(async () => decide(student, (await current()).id, decision), "no longer waiting");
    const outsider = { ...user("COLLEGE_ADMIN"), campus: "Another Campus" };
    await refused(async () => decide(outsider, (await current()).id, decision), "Not found");
    expect(await getReview(outsider, applicationId)).toBeNull();
    expect(await getReview(user("ACADEMIC_WING"), applicationId)).toBeNull();
    expect((await getQueue(outsider)).length).toBe(0);
    for (const file of await files()) expect(await readDocument(outsider, file.id)).toBeNull();

    const first = await current();
    await approve("COLLEGE_ADMIN");
    // An office that already decided can look, but not decide again or for the next office.
    await refused(() => decide(user("COLLEGE_ADMIN"), first.id, decision), "no longer waiting");
    await refused(() => act("COLLEGE_ADMIN", decision), "no longer waiting");
  });

  test("a page left open on an older attempt cannot decide the new one", async () => {
    const old = await current();
    await reject("COLLEGE_ADMIN");
    await submitLetter(student);
    const decision = await approval();
    await refused(() => decide(user("COLLEGE_ADMIN"), old.id, decision), "no longer waiting");
  });

  test("another student cannot read any file", async () => {
    for (const role of ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF"] as const) await approve(role);
    const other = await newStudent();
    const all = await files();
    expect(all.length).toBe(5);
    for (const file of all) expect(await readDocument(other, file.id)).toBeNull();
    const readable = async (role: Role) => {
      const kinds: string[] = [];
      for (const file of all) if (await readDocument(user(role), file.id)) kinds.push(file.kind);
      return kinds.sort();
    };
    expect(await readable("COLLEGE_ADMIN")).toEqual(["FSU_LETTER", "STAMPED_FSU_LETTER", "STUDENT_ID"]);
    expect(await readable("ACADEMIC_WING")).toEqual(["CAMPUS_LETTER", "STAMPED_FSU_LETTER", "STUDENT_ID"]);
    expect(await readable("CAMPUS_CHIEF")).toEqual(["CAMPUS_LETTER", "SIGNED_CAMPUS_LETTER", "STUDENT_ID"]);
    expect(await readable("TU_ADMIN")).toEqual(["SIGNED_CAMPUS_LETTER", "STUDENT_ID"]);
    expect(await readable("HOSPITAL")).toEqual([]);
  });
});

test("simultaneous decisions: only the first succeeds, and the loser's file is removed", async () => {
  for (let round = 0; round < 5; round++) {
    student = await newStudent();
    applicationId = await submitLetter(student);
    const { id } = await current();
    const stored = (await readdir(dir)).length;
    const office = user("COLLEGE_ADMIN");
    const decisions: Decision[] = [
      await approval(), await approval(), { type: "REJECT", comment: "No" }, { type: "RETURN", to: "STUDENT", comment: "Fix" },
    ];
    const results = await Promise.allSettled(decisions.map((d) => decide(office, id, d)));
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    const history = await events();
    expect(history.filter((e) => ["APPROVED", "REJECTED", "RETURNED"].includes(e.type)).length).toBe(1);
    expect((await messages(student)).length).toBe(1);
    const stamped = (await files("STAMPED_FSU_LETTER")).length;
    expect((await readdir(dir)).length).toBe(stored + stamped);
  }
});

test("a decision racing the student's own writes does not deadlock", async () => {
  for (let round = 0; round < 10; round++) {
    student = await newStudent();
    applicationId = await submitLetter(student);
    const { id } = await current();
    const results = await Promise.allSettled([
      decide(user("COLLEGE_ADMIN"), id, { type: "REJECT", comment: "No" }),
      saveDraft(student.id, EMPTY_LETTER, 0),
      saveDraft(student.id, EMPTY_LETTER, 0),
    ]);
    expect(results[0]!.status).toBe("fulfilled");
    for (const result of results)
      if (result.status === "rejected") expect(result.reason.message).toMatch(/already submitted|saved elsewhere/);
  }
});

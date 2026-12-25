import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, desc, eq, ne } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { STAGE_ROLE, STAGES, type Role } from "@/lib/domain";
import { canReadEvent, canViewApplication } from "@/server/authorization/policy";
import { historyScope } from "@/server/authorization/scope";
import { getDb } from "@/server/db";
import { applicationEvents, applications, hospitals, notifications, stageSubmissions } from "@/server/db/schema";
import { getHistory, HISTORY_PAGE } from "@/server/history";
import { getInsurance, seedInsurance } from "@/server/insurance";
import { getNotifications, NOTIFICATION_PAGE, openNotificationFor } from "@/server/queries";
import { submitRequest } from "@/server/request/service";
import { decide, type Decision } from "@/server/review/service";
import { getUploads, resubmit, saveUpload, submitApplication, submitToTu } from "@/server/student/service";
import { loadApplication } from "@/server/workflow";
import { createUserForEachRole, failure, setUpTestDatabase } from "./test-database";

setUpTestDatabase();

type Account = Awaited<ReturnType<typeof createUserForEachRole>>[number];
let accounts: Account[];
let dir: string;
let applicationId: string;
let pages = 0;
const user = (role: Role) => accounts.find((account) => account.role === role)!;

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
  doc.addPage([300 + ++pages, 400]);
  return doc.save();
}

async function submitLetter() {
  const student = user("STUDENT");
  await saveUpload(student.id, "FSU_LETTER", "letter.pdf", await pdf());
  await saveUpload(student.id, "STUDENT_ID", "id.pdf", await pdf());
  const uploads = await getUploads(student.id);
  const id = (kind: string) => uploads.find((upload) => upload.kind === kind)!.id;
  applicationId = await submitApplication(student, { letter: id("FSU_LETTER"), idCard: id("STUDENT_ID") });
}

async function current() {
  const [application] = await getDb().select().from(applications).where(eq(applications.id, applicationId));
  const [row] = await getDb().select().from(stageSubmissions)
    .where(and(eq(stageSubmissions.applicationId, applicationId), eq(stageSubmissions.stage, application!.currentStage)))
    .orderBy(desc(stageSubmissions.attempt)).limit(1);
  return { application: application!, row: row! };
}
const act = async (role: Role, decision: Decision) => decide(user(role), (await current()).row.id, decision);
const approve = async (role: Role) =>
  act(role, { type: "APPROVE", comment: "", file: { name: "scan.pdf", bytes: await pdf() } });

async function sendRequest() {
  const [hospital] = await getDb().select().from(hospitals);
  await submitRequest(user("STUDENT"), { hospitalId: hospital!.id, note: "", tests: [{ name: "X-ray" }] });
}

test("every stage sends the application back once, and it still completes", async () => {
  await submitLetter();
  await act("COLLEGE_ADMIN", { type: "RETURN", to: "STUDENT", comment: "Fix the date" });
  await submitLetter();
  await approve("COLLEGE_ADMIN");

  await act("ACADEMIC_WING", { type: "RETURN", to: "STUDENT", comment: "Fix the name" });
  await submitLetter();
  await approve("COLLEGE_ADMIN");
  await approve("ACADEMIC_WING");

  await act("CAMPUS_CHIEF", { type: "RETURN", to: "ACADEMIC_WING", comment: "Wrong letter" });
  await approve("ACADEMIC_WING");
  await approve("CAMPUS_CHIEF");

  await submitToTu(user("STUDENT"));
  await act("TU_ADMIN", { type: "RETURN", to: "STUDENT", comment: "Explain" });
  await resubmit(user("STUDENT"), "Explained");
  await approve("TU_ADMIN");

  await sendRequest();
  await act("HOSPITAL", { type: "RETURN", to: "STUDENT", comment: "Add the slip" });
  await sendRequest();
  await approve("HOSPITAL");

  expect((await current()).application.status).toBe("COMPLETED");
}, 30_000);

describe("history", () => {
  const roles = ["STUDENT", ...STAGES.map((stage) => STAGE_ROLE[stage])] as Role[];

  test.each(roles)("%s: the database filter matches canReadEvent", async (role) => {
    const { facts } = (await loadApplication(getDb(), applicationId))!;
    const viewer = user(role);
    expect(canViewApplication(viewer, facts)).toBe(true);
    const all = await getDb().select().from(applicationEvents).where(and(
      eq(applicationEvents.applicationId, applicationId), ne(applicationEvents.type, "DOWNLOADED"),
    ));
    const filtered = await getDb().select().from(applicationEvents).where(and(
      eq(applicationEvents.applicationId, applicationId), ne(applicationEvents.type, "DOWNLOADED"),
      historyScope(viewer, facts),
    ));
    const expected = all.filter((event) => canReadEvent(viewer, facts, {
      ...event, returnedTo: (event.metadata?.returnedTo as never) ?? null,
    }));
    expect(filtered.map(({ id }) => id).sort()).toEqual(expected.map(({ id }) => id).sort());
  });

  test("pages do not overlap, carry the actor, and clamp past the end", async () => {
    const { facts } = (await loadApplication(getDb(), applicationId))!;
    const viewer = user("STUDENT");
    const first = await getHistory(viewer, applicationId, facts, 0);
    const second = await getHistory(viewer, applicationId, facts, 1);
    expect(first.history).toHaveLength(HISTORY_PAGE);
    expect(first.history.at(-1)!.id).toBeGreaterThan(second.history[0]!.id);
    expect(first.history[0]).toMatchObject({ actorRole: "HOSPITAL", actorName: "Test HOSPITAL" });
    const last = await getHistory(viewer, applicationId, facts, 999);
    expect(last.historyPage).toBe(last.historyPages - 1);
  });

  test("events cannot be changed", async () => {
    expect(await failure(getDb().delete(applicationEvents).execute())).toBeTruthy();
  });
});

describe("notifications", () => {
  test("pages hold one extra row when there is more", async () => {
    const id = user("STUDENT").id;
    await getDb().insert(notifications)
      .values(Array.from({ length: NOTIFICATION_PAGE + 1 }, (_, i) => ({ userId: id, message: `n${i}` })));
    expect(await getNotifications(id, 0)).toHaveLength(NOTIFICATION_PAGE + 1);
    expect((await getNotifications(id, 1)).length).toBeGreaterThan(0);
  });

  test("only the owner can mark one read", async () => {
    const [mine] = await getNotifications(user("STUDENT").id);
    expect(await openNotificationFor(user("TU_ADMIN").id, mine!.id)).toBeNull();
    expect(await openNotificationFor(user("STUDENT").id, mine!.id)).not.toBeNull();
    const [after] = await getNotifications(user("STUDENT").id);
    expect(after!.readAt).not.toBeNull();
  });
});

describe("insurance data", () => {
  const empty = { covered: [], notCovered: [], discounts: [], hospitals: [] };

  test("the shipped file is valid and loads nothing", async () => {
    expect(await seedInsurance(await Bun.file("data/insurance.json").json())).toEqual({ items: 0, hospitals: 0 });
  });

  test("loading replaces, and a bad file changes nothing", async () => {
    // Test values only. They are not real coverage, hospitals or numbers.
    const data = {
      ...empty,
      covered: [{ title: "TEST ENTRY" }],
      hospitals: [{ name: "TEST HOSPITAL", address: "TEST ADDRESS", phones: ["000000000"] }],
    };
    await seedInsurance(data);
    await seedInsurance(data);
    expect((await getInsurance()).covered).toHaveLength(1);

    for (const bad of [
      { ...empty, coverred: [] },
      { ...empty, hospitals: [{ name: "A", address: "B", phones: [] }] },
      { ...empty, hospitals: [data.hospitals[0], data.hospitals[0]] },
    ]) expect(await failure(seedInsurance(bad))).toBeTruthy();
    expect((await getInsurance()).hospitals).toHaveLength(1);
  });
});
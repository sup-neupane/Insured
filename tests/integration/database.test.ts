import { beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { STAGE_ROLE, STAGES, type Role, type Stage } from "@/lib/domain";
import { getDb } from "@/server/db";
import { applicationEvents, applications, stageSubmissions, users } from "@/server/db/schema";
import { getActiveApplication, getQueue } from "@/server/queries";
import { createUserForEachRole, setUpTestDatabase } from "./test-database";

setUpTestDatabase();

let accounts: Awaited<ReturnType<typeof createUserForEachRole>>;
beforeAll(async () => {
  accounts = await createUserForEachRole();
});
const user = (role: Role) => accounts.find((account) => account.role === role)!;

/** Runs a statement that must fail and returns the database's message. */
async function failure(query: PromiseLike<unknown>): Promise<string> {
  try {
    await query;
  } catch (error) {
    return String((error as Error).cause ?? error);
  }
  throw new Error("The database accepted it.");
}

async function setStage(applicationId: string, currentStage: Stage) {
  await getDb().update(applications).set({ currentStage }).where(sql`id = ${applicationId}`);
}

describe("constraints", () => {
  const base = { fullName: "X", passwordHash: "x" };

  test("logins, campus and hospital must match the role", async () => {
    const insert = (values: typeof users.$inferInsert) => failure(getDb().insert(users).values(values));
    expect(await insert({ ...base, role: "STUDENT", campus: "C" })).toContain("users_login_matches_role");
    expect(await insert({ ...base, role: "TU_ADMIN", rollNumber: "R1" })).toContain("users_login_matches_role");
    expect(await insert({ ...base, role: "CAMPUS_CHIEF", username: "c" })).toContain("users_campus_matches_role");
    expect(await insert({ ...base, role: "HOSPITAL", username: "h" })).toContain("users_hospital_matches_role");
  });
});

describe("applications", () => {
  let applicationId: string;
  beforeAll(async () => {
    const [application] = await getDb()
      .insert(applications)
      .values({ studentId: user("STUDENT").id, campus: "Pulchowk Campus" })
      .returning();
    applicationId = application!.id;
  });

  test("a student has at most one active application", async () => {
    const second = getDb()
      .insert(applications)
      .values({ studentId: user("STUDENT").id, campus: "Pulchowk Campus" });
    expect(await failure(second)).toContain("applications_one_active_per_student");
  });

  test("events cannot be changed, deleted or truncated", async () => {
    await getDb().insert(applicationEvents).values({
      applicationId,
      actorId: user("STUDENT").id,
      actorRole: "STUDENT",
      type: "CREATED",
      stage: "COLLEGE_ADMIN",
    });
    const db = getDb();
    expect(await failure(db.update(applicationEvents).set({ comment: "edited" }))).toContain("append-only");
    expect(await failure(db.delete(applicationEvents))).toContain("append-only");
    expect(await failure(db.execute(sql`truncate application_events`))).toContain("append-only");
    expect(await db.$count(applicationEvents)).toBe(1);
  });

  test("a submission shows up only in the queue of its current office", async () => {
    for (const stage of STAGES) {
      await setStage(applicationId, stage);
      await getDb().insert(stageSubmissions).values({
        applicationId,
        stage,
        attempt: 1,
        status: "SUBMITTED",
        hospitalId: stage === "HOSPITAL" ? user("HOSPITAL").hospitalId : null,
      });
      for (const account of accounts) {
        const expected = account.role === STAGE_ROLE[stage] ? 1 : 0;
        expect([stage, account.role, (await getQueue(account)).length]).toEqual([stage, account.role, expected]);
      }
    }
    expect(await getActiveApplication(user("STUDENT").id)).toEqual({ currentStage: "HOSPITAL", status: "SUBMITTED" });
  });

  test("another campus and another hospital get an empty queue", async () => {
    expect(await getQueue({ ...user("HOSPITAL"), hospitalId: crypto.randomUUID() })).toEqual([]);
    await setStage(applicationId, "COLLEGE_ADMIN");
    expect(await getQueue({ ...user("COLLEGE_ADMIN"), campus: "Another Campus" })).toEqual([]);
  });

  test("a resubmission appears once, not beside the attempt it replaced", async () => {
    await setStage(applicationId, "ACADEMIC_WING");
    await getDb().update(stageSubmissions).set({ status: "REVISION_REQUIRED" }).where(sql`stage = 'ACADEMIC_WING'`);
    expect((await getQueue(user("ACADEMIC_WING"))).map((row) => row.status)).toEqual(["REVISION_REQUIRED"]);
    await getDb()
      .insert(stageSubmissions)
      .values({ applicationId, stage: "ACADEMIC_WING", attempt: 2, status: "SUBMITTED" });
    expect((await getQueue(user("ACADEMIC_WING"))).map((row) => row.status)).toEqual(["SUBMITTED"]);
  });
});

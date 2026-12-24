import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { changePassword } from "@/server/auth/change-password";
import { AccountImportError, createAccounts, type NewAccount } from "@/server/auth/create-accounts";
import { ACCOUNT_LIMIT, authenticate } from "@/server/auth/login";
import { takeAttempt } from "@/server/auth/rate-limit";
import { createSession, deleteSession, findViewer } from "@/server/auth/sessions";
import { getDb } from "@/server/db";
import { hospitals, loginAttempts, sessions, users } from "@/server/db/schema";
import { createUserForEachRole, PASSWORD, setUpTestDatabase } from "./test-database";

setUpTestDatabase();

let accounts: Awaited<ReturnType<typeof createUserForEachRole>>;
beforeAll(async () => {
  accounts = await createUserForEachRole();
});
const student = () => accounts.find((user) => user.role === "STUDENT")!;

const login = (identifier: string, password = PASSWORD, kind = "student") =>
  authenticate({ kind, identifier, password }, null);
const INVALID = { ok: false, reason: "INVALID" } as const;

describe("login", () => {
  test("students use a roll number, in any case; staff use a username", async () => {
    expect(await login(" student ")).toMatchObject({ ok: true, user: { role: "STUDENT" } });
    expect(await login("TU_Admin", PASSWORD, "staff")).toMatchObject({ ok: true, user: { role: "TU_ADMIN" } });
  });

  test("the two kinds do not mix", async () => {
    expect(await login("tu_admin")).toEqual(INVALID);
    expect(await login("STUDENT", PASSWORD, "staff")).toEqual(INVALID);
  });

  test("a roll number alone, a wrong password and an unknown account all fail alike", async () => {
    expect(await login("STUDENT", "")).toEqual(INVALID);
    expect(await login("STUDENT", "wrong password")).toEqual(INVALID);
    expect(await login("NOBODY")).toEqual(INVALID);
    expect(await login("NOBODY", "no account has this password")).toEqual(INVALID);
    expect(await authenticate({ kind: "root", identifier: "STUDENT", password: PASSWORD }, null)).toEqual(INVALID);
  });

  test("a deactivated account cannot log in and loses its session", async () => {
    const { token } = await createSession(student().id);
    await getDb().update(users).set({ isActive: false }).where(eq(users.id, student().id));
    expect(await login("STUDENT")).toEqual(INVALID);
    expect(await findViewer(token)).toBeNull();
    await getDb().update(users).set({ isActive: true }).where(eq(users.id, student().id));
  });

  test("passwords are stored as Argon2id", () => {
    expect(student().passwordHash).toStartWith("$argon2id$");
  });
});

describe("rate limiting", () => {
  test("parallel failures cannot pass the limit, and the right password is then refused too", async () => {
    const results = await Promise.all(
      Array.from({ length: ACCOUNT_LIMIT + 5 }, () => login("LOCKED-OUT", "wrong password")),
    );
    expect(results.filter((r) => !r.ok && r.reason === "INVALID")).toHaveLength(ACCOUNT_LIMIT);
    expect(results.filter((r) => !r.ok && r.reason === "RATE_LIMITED")).toHaveLength(5);

    await getDb().insert(loginAttempts).values({
      key: "account:staff:hospital",
      count: ACCOUNT_LIMIT,
      windowStart: new Date(),
    });
    expect(await login("hospital", PASSWORD, "staff")).toEqual({ ok: false, reason: "RATE_LIMITED" });
  });

  test("the limit ends after the window", async () => {
    await getDb()
      .update(loginAttempts)
      .set({ windowStart: new Date(Date.now() - 16 * 60 * 1000) })
      .where(eq(loginAttempts.key, "account:staff:hospital"));
    expect(await login("hospital", PASSWORD, "staff")).toMatchObject({ ok: true });
  });

  test("a success clears the account's failures and gives back the address's attempt", async () => {
    const from = (password: string) =>
      authenticate({ kind: "student", identifier: "STUDENT", password }, "9.9.9.9");
    await from("wrong password");
    await from(PASSWORD);
    const rows = await getDb().select().from(loginAttempts);
    expect(rows.find((row) => row.key === "account:student:STUDENT")).toBeUndefined();
    expect(rows.find((row) => row.key === "ip:9.9.9.9")?.count).toBe(1);
  });

  test("an address over its limit is refused for every account", async () => {
    for (let i = 0; i < 100; i++) await takeAttempt("ip:8.8.8.8", 100);
    expect(
      await authenticate({ kind: "student", identifier: "STUDENT", password: PASSWORD }, "8.8.8.8"),
    ).toEqual({ ok: false, reason: "RATE_LIMITED" });
  });
});

describe("sessions", () => {
  test("only a hash of the token is stored, and logout ends the session", async () => {
    const { token } = await createSession(student().id);
    expect(await getDb().select().from(sessions).where(eq(sessions.tokenHash, token))).toEqual([]);

    const viewer = await findViewer(token);
    expect(viewer).toMatchObject({ role: "STUDENT", loginName: "STUDENT" });
    expect(viewer).not.toHaveProperty("passwordHash");

    await deleteSession(token);
    expect(await findViewer(token)).toBeNull();
  });

  test("an expired session is refused", async () => {
    const { token } = await createSession(student().id);
    await getDb().update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await findViewer(token)).toBeNull();
  });
});

describe("changing a password", () => {
  test("refuses short, unconfirmed, unchanged and unproven passwords", async () => {
    const attempt = (current: string, next: string, confirm = next) =>
      changePassword(student().id, { current, next, confirm });
    expect(await attempt(PASSWORD, "short")).toMatchObject({ field: "next" });
    expect(await attempt(PASSWORD, "a new password", "another one")).toMatchObject({ field: "confirm" });
    expect(await attempt(PASSWORD, PASSWORD)).toMatchObject({ field: "next" });
    expect(await attempt("not my password", "a new password")).toMatchObject({ field: "current" });
  });

  test("ends every session and clears the temporary flag", async () => {
    const { token } = await createSession(student().id);
    await getDb().update(users).set({ mustChangePassword: true }).where(eq(users.id, student().id));
    const next = "a brand new password";
    expect(await changePassword(student().id, { current: PASSWORD, next, confirm: next })).toEqual({ ok: true });
    expect(await findViewer(token)).toBeNull();
    expect(await login("STUDENT")).toEqual(INVALID);
    expect(await login("STUDENT", next)).toMatchObject({ ok: true, user: { mustChangePassword: false } });
  });
});

describe("creating accounts from a CSV", () => {
  const HEADER = "role,roll_number,username,full_name,campus,hospital";
  const run = async (lines: string[], createHospitals = false) => {
    let delivered: NewAccount[] = [];
    await createAccounts([HEADER, ...lines].join("\n"), {
      createHospitals,
      deliver: async (created) => void (delivered = created),
    });
    return delivered;
  };
  const problems = async (lines: string[]) => {
    const total = await getDb().$count(users);
    const error = await run(lines).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AccountImportError);
    expect(await getDb().$count(users)).toBe(total);
    return (error as AccountImportError).problems.join("\n");
  };

  test("creates accounts whose temporary passwords work and must be changed", async () => {
    const created = await run(
      ['STUDENT,079bct001,,"Rai, Asmita",Pulchowk Campus,', "HOSPITAL,,Desk.One,Front Desk,,New Hospital"],
      true,
    );
    expect(created.map((a) => a.login)).toEqual(["079BCT001", "desk.one"]);
    expect(new Set(created.map((a) => a.password)).size).toBe(2);
    expect(await login("079BCT001", created[0]!.password)).toMatchObject({
      ok: true,
      user: { mustChangePassword: true },
    });
    expect(await getDb().select().from(hospitals).where(eq(hospitals.name, "New Hospital"))).toHaveLength(1);
  });

  test("creates nothing when any line is wrong", async () => {
    const good = "STUDENT,079BCT009,,Good Line,Pulchowk Campus,";
    expect(await problems([good, "STUDENT,,,No Roll,Pulchowk Campus,"])).toContain("Line 3: roll_number");
    expect(await problems([good, "BOSS,,boss,Boss,,"])).toContain("Line 3: role must be one of");
    expect(await problems([good, "TU_ADMIN,079X,tu1,Both,,"])).toContain("roll_number must be empty");
    expect(await problems([good, good])).toContain("appears twice");
    expect(await problems([good, "STUDENT,079bct001,,Again,Pulchowk Campus,"])).toContain("already has an account");
    expect(await problems([good, "HOSPITAL,,h2,Desk,,Typo Hospital"])).toContain("Unknown hospital");
    expect(await problems([])).toContain("no accounts");
  });

  test("creates nothing when the passwords cannot be delivered", async () => {
    const csv = `${HEADER}\nSTUDENT,079BCT010,,Lost Password,Pulchowk Campus,`;
    const failing = createAccounts(csv, {
      createHospitals: false,
      deliver: () => Promise.reject(new Error("disk full")),
    });
    expect(failing).rejects.toThrow("disk full");
    await failing.catch(() => {});
    expect(await getDb().$count(users, eq(users.rollNumber, "079BCT010"))).toBe(0);
  });
});

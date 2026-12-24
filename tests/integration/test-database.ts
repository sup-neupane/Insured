import { afterAll, beforeAll } from "bun:test";
import { randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { Role } from "@/lib/domain";
import { hashPassword } from "@/server/auth/password";
import { getDb } from "@/server/db";
import { hospitals, users } from "@/server/db/schema";

/** Gives a test file its own migrated database, so tests never touch development data. */
export function setUpTestDatabase() {
  const original = process.env.DATABASE_URL;
  if (!original) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  const name = `insured_test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(original, { max: 1, onnotice: () => {} });

  beforeAll(async () => {
    await admin.unsafe(`create database ${name}`);
    const url = new URL(original);
    url.pathname = `/${name}`;
    process.env.DATABASE_URL = url.href;
    delete (globalThis as { insuredDb?: unknown }).insuredDb;

    const client = postgres(url.href, { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    await client.end();
  });

  afterAll(async () => {
    await getDb().$client.end();
    delete (globalThis as { insuredDb?: unknown }).insuredDb;
    process.env.DATABASE_URL = original;
    await admin.unsafe(`drop database ${name} with (force)`);
    await admin.end();
  });
}

/**
 * The message a promise fails with. Use this instead of `expect(promise).rejects`, which
 * blocks Bun's event loop and hangs when the promise is a database transaction.
 */
export async function failure(promise: Promise<unknown>): Promise<string> {
  const error = await promise.then(() => null, (e: Error) => e);
  if (!error) throw new Error("It did not fail.");
  return error.message;
}

export const PASSWORD = "correct horse battery";

/** One ready-to-use account per role. The login name is the role in the right case. */
export async function createUserForEachRole() {
  const passwordHash = await hashPassword(PASSWORD);
  const [hospital] = await getDb().insert(hospitals).values({ name: "Test Hospital" }).returning();
  const staff = (role: Role, campus: string | null, hospitalId: string | null = null) => ({
    role,
    username: role.toLowerCase(),
    fullName: `Test ${role}`,
    campus,
    hospitalId,
    passwordHash,
    mustChangePassword: false,
  });
  return getDb()
    .insert(users)
    .values([
      {
        role: "STUDENT",
        rollNumber: "STUDENT",
        fullName: "Test STUDENT",
        campus: "Pulchowk Campus",
        passwordHash,
        mustChangePassword: false,
      },
      staff("COLLEGE_ADMIN", "Pulchowk Campus"),
      staff("ACADEMIC_WING", "Pulchowk Campus"),
      staff("CAMPUS_CHIEF", "Pulchowk Campus"),
      staff("TU_ADMIN", null),
      staff("HOSPITAL", null, hospital!.id),
    ])
    .returning();
}

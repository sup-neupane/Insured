import { eq, lt, sql } from "drizzle-orm";
import { getDb } from "../db";
import { loginAttempts } from "../db/schema";

const WINDOW_MINUTES = 15;
const windowExpired = sql`${loginAttempts.windowStart} < now() - make_interval(mins => ${WINDOW_MINUTES})`;

/**
 * Counts an attempt before the password is checked, in one statement, so parallel
 * requests cannot slip past the limit. Returns false once the limit is passed.
 */
export async function takeAttempt(key: string, limit: number): Promise<boolean> {
  const [row] = await getDb()
    .insert(loginAttempts)
    .values({ key, count: 1, windowStart: sql`now()` })
    .onConflictDoUpdate({
      target: loginAttempts.key,
      set: {
        count: sql`case when ${windowExpired} then 1 else ${loginAttempts.count} + 1 end`,
        windowStart: sql`case when ${windowExpired} then now() else ${loginAttempts.windowStart} end`,
      },
    })
    .returning({ count: loginAttempts.count });
  return row !== undefined && row.count <= limit;
}

/** Gives one attempt back after a success, so only failures count. */
export async function returnAttempt(key: string): Promise<void> {
  await getDb()
    .update(loginAttempts)
    .set({ count: sql`greatest(${loginAttempts.count} - 1, 0)` })
    .where(eq(loginAttempts.key, key));
}

export async function clearAttempts(key: string): Promise<void> {
  await getDb().delete(loginAttempts).where(eq(loginAttempts.key, key));
}

export async function deleteExpiredAttempts(): Promise<void> {
  await getDb().delete(loginAttempts).where(lt(loginAttempts.windowStart, sql`now() - interval '1 day'`));
}

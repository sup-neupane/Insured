import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { sessions, users } from "../db/schema";
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from "./password";
import { clearAttempts, takeAttempt } from "./rate-limit";
import { ACCOUNT_LIMIT } from "./login";

export type PasswordField = "current" | "next" | "confirm";
export type ChangePasswordResult =
  | { ok: true }
  | { ok: false; field: PasswordField; message: string };

const fail = (field: PasswordField, message: string): ChangePasswordResult => ({
  ok: false,
  field,
  message,
});

/** On success every session of the user ends; the caller starts a new one. */
export async function changePassword(
  userId: string,
  input: Record<PasswordField, string>,
): Promise<ChangePasswordResult> {
  if (input.next.length < MIN_PASSWORD_LENGTH) {
    return fail("next", `Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (input.next.length > MAX_PASSWORD_LENGTH) {
    return fail("next", `Use at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  if (input.next !== input.confirm) return fail("confirm", "The two passwords do not match.");
  if (input.next === input.current) return fail("next", "Choose a password different from the current one.");

  const key = `change-password:${userId}`;
  if (!(await takeAttempt(key, ACCOUNT_LIMIT))) {
    return fail("current", "Too many attempts. Try again in 15 minutes.");
  }

  const [user] = await getDb()
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  const matches =
    input.current.length <= MAX_PASSWORD_LENGTH &&
    (await verifyPassword(user?.passwordHash, input.current));
  if (!matches) return fail("current", "This is not your current password.");

  const passwordHash = await hashPassword(input.next);
  await getDb().transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, mustChangePassword: false })
      .where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
  });
  await clearAttempts(key);
  return { ok: true };
}

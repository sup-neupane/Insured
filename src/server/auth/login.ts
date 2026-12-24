import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Role } from "@/lib/domain";
import { getDb } from "../db";
import { users } from "../db/schema";
import { MAX_PASSWORD_LENGTH, verifyPassword } from "./password";
import { clearAttempts, deleteExpiredAttempts, returnAttempt, takeAttempt } from "./rate-limit";
import { deleteExpiredSessions } from "./sessions";

export const ACCOUNT_LIMIT = 10;
const IP_LIMIT = 100;

const credentials = z.object({
  kind: z.enum(["student", "staff"]),
  identifier: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

export type LoginResult =
  | { ok: true; user: { id: string; role: Role; mustChangePassword: boolean } }
  | { ok: false; reason: "INVALID" | "RATE_LIMITED" };

export const normalizeRollNumber = (value: string) => value.trim().toUpperCase();
export const normalizeUsername = (value: string) => value.trim().toLowerCase();

export async function authenticate(input: unknown, ip: string | null): Promise<LoginResult> {
  const parsed = credentials.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const { kind, password } = parsed.data;

  const isStudent = kind === "student";
  const identifier = isStudent
    ? normalizeRollNumber(parsed.data.identifier)
    : normalizeUsername(parsed.data.identifier);

  const accountKey = `account:${kind}:${identifier}`;
  const ipKey = ip && `ip:${ip}`;
  if (ipKey && !(await takeAttempt(ipKey, IP_LIMIT))) return { ok: false, reason: "RATE_LIMITED" };
  if (!(await takeAttempt(accountKey, ACCOUNT_LIMIT))) return { ok: false, reason: "RATE_LIMITED" };

  const [user] = await getDb()
    .select({
      id: users.id,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(
      and(
        eq(isStudent ? users.rollNumber : users.username, identifier),
        eq(users.isActive, true),
      ),
    );

  if (!(await verifyPassword(user?.passwordHash, password)) || !user) {
    return { ok: false, reason: "INVALID" };
  }

  await Promise.all([
    clearAttempts(accountKey),
    ipKey ? returnAttempt(ipKey) : undefined,
    deleteExpiredAttempts(),
    deleteExpiredSessions(),
  ]);
  return {
    ok: true,
    user: { id: user.id, role: user.role, mustChangePassword: user.mustChangePassword },
  };
}

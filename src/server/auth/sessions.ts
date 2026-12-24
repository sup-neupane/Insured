import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import type { Role } from "@/lib/domain";
import { getDb } from "../db";
import { hospitals, sessions, users } from "../db/schema";

export const SESSION_COOKIE = "insured_session";
const SESSION_HOURS = 12;

/** The logged-in user. Never carries the password hash. */
export type Viewer = {
  id: string;
  role: Role;
  fullName: string;
  /** Roll number for students, username for staff. */
  loginName: string;
  campus: string | null;
  hospitalId: string | null;
  hospitalName: string | null;
  mustChangePassword: boolean;
};

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  await getDb().insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function findViewer(token: string): Promise<Viewer | null> {
  const [row] = await getDb()
    .select({
      id: users.id,
      role: users.role,
      fullName: users.fullName,
      rollNumber: users.rollNumber,
      username: users.username,
      campus: users.campus,
      hospitalId: users.hospitalId,
      hospitalName: hospitals.name,
      mustChangePassword: users.mustChangePassword,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(hospitals, eq(hospitals.id, users.hospitalId))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        gt(sessions.expiresAt, new Date()),
        eq(users.isActive, true),
      ),
    );
  if (!row) return null;
  const { rollNumber, username, ...viewer } = row;
  return { ...viewer, loginName: rollNumber ?? username ?? "" };
}

export async function deleteSession(token: string): Promise<void> {
  await getDb().delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function deleteExpiredSessions(): Promise<void> {
  await getDb().delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

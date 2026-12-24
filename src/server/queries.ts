import { and, asc, count, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "./db";
import { applications, notifications, stageSubmissions, users } from "./db/schema";
import { queueScope } from "./authorization/scope";
import type { Actor } from "./authorization/policy";

/** The student's active application and its current status, or null. */
export async function getActiveApplication(studentId: string) {
  const [row] = await getDb()
    .select({ currentStage: applications.currentStage, status: stageSubmissions.status })
    .from(applications)
    .innerJoin(
      stageSubmissions,
      and(
        eq(stageSubmissions.applicationId, applications.id),
        eq(stageSubmissions.stage, applications.currentStage),
      ),
    )
    .where(and(eq(applications.studentId, studentId), eq(applications.status, "ACTIVE")))
    .orderBy(desc(stageSubmissions.attempt))
    .limit(1);
  return row ?? null;
}

/** Submissions waiting for the actor's office, oldest first. */
export function getQueue(actor: Actor) {
  return getDb()
    .select({
      id: stageSubmissions.id,
      status: stageSubmissions.status,
      studentName: users.fullName,
      rollNumber: users.rollNumber,
    })
    .from(stageSubmissions)
    .innerJoin(applications, eq(applications.id, stageSubmissions.applicationId))
    .innerJoin(users, eq(users.id, applications.studentId))
    .where(queueScope(actor))
    .orderBy(asc(stageSubmissions.submittedAt), asc(stageSubmissions.createdAt))
    .limit(50);
}

export function getNotifications(userId: string) {
  return getDb()
    .select({
      id: notifications.id,
      message: notifications.message,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
}

export async function countUnreadNotifications(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ total: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.total ?? 0;
}

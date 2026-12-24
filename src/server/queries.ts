import { and, asc, count, desc, eq, isNull } from "drizzle-orm";
import type { QueueFilter } from "@/lib/review";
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

export const QUEUE_PAGE = 50;

/**
 * One page of the actor's queue, plus one row if there is a next page. Waiting submissions
 * come oldest first, decided ones newest first.
 */
export function getQueue(actor: Actor, filter: QueueFilter = "pending", page = 0) {
  return getDb()
    .select({
      id: stageSubmissions.id,
      applicationId: applications.id,
      status: stageSubmissions.status,
      studentName: users.fullName,
      rollNumber: users.rollNumber,
    })
    .from(stageSubmissions)
    .innerJoin(applications, eq(applications.id, stageSubmissions.applicationId))
    .innerJoin(users, eq(users.id, applications.studentId))
    .where(queueScope(actor, filter))
    .orderBy(
      ...(filter === "pending"
        ? [asc(stageSubmissions.submittedAt), asc(stageSubmissions.createdAt)]
        : [desc(stageSubmissions.decidedAt)]),
      asc(stageSubmissions.id),
    )
    .limit(QUEUE_PAGE + 1)
    .offset(page * QUEUE_PAGE);
}

export async function countPending(actor: Actor): Promise<number> {
  const [row] = await getDb()
    .select({ total: count() })
    .from(stageSubmissions)
    .innerJoin(applications, eq(applications.id, stageSubmissions.applicationId))
    .where(queueScope(actor));
  return row?.total ?? 0;
}

export function getNotifications(userId: string) {
  return getDb()
    .select({
      id: notifications.id,
      applicationId: notifications.applicationId,
      message: notifications.message,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(50);
}

export async function markNotificationsRead(userId: string) {
  await getDb()
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}

export async function countUnreadNotifications(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ total: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.total ?? 0;
}

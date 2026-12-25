import { and, count, desc, eq, inArray, ne } from "drizzle-orm";
import type { DocumentKind, Stage } from "@/lib/domain";
import { historyScope } from "./authorization/scope";
import type { Actor, ApplicationFacts } from "./authorization/policy";
import { getDb } from "./db";
import { applicationEvents, documents, users } from "./db/schema";

/** The timeline of one application. Call only after `canViewApplication`. */

export const HISTORY_PAGE = 20;

function visible(viewer: Actor, applicationId: string, facts: ApplicationFacts) {
  return and(
    eq(applicationEvents.applicationId, applicationId),
    // Reads are recorded for audit and are not part of the timeline.
    ne(applicationEvents.type, "DOWNLOADED"),
    historyScope(viewer, facts),
  );
}

function select() {
  return getDb()
    .select({
      id: applicationEvents.id,
      submissionId: applicationEvents.submissionId,
      type: applicationEvents.type,
      stage: applicationEvents.stage,
      comment: applicationEvents.comment,
      metadata: applicationEvents.metadata,
      createdAt: applicationEvents.createdAt,
      actorName: users.fullName,
      actorRole: applicationEvents.actorRole,
      documentKind: documents.kind,
    })
    .from(applicationEvents)
    .innerJoin(users, eq(users.id, applicationEvents.actorId))
    .leftJoin(documents, eq(documents.id, applicationEvents.documentId));
}

function shape({ metadata, documentKind, ...event }: Awaited<ReturnType<typeof select>>[number]) {
  return {
    ...event,
    documentKind: documentKind as DocumentKind | null,
    returnedTo: (metadata?.returnedTo as Stage | undefined) ?? null,
  };
}
export type HistoryEvent = ReturnType<typeof shape>;

/** One page, newest first. A page past the end is answered with the last one. */
export async function getHistory(viewer: Actor, applicationId: string, facts: ApplicationFacts, page = 0) {
  const where = visible(viewer, applicationId, facts);
  const [row] = await getDb().select({ total: count() }).from(applicationEvents).where(where);
  const pages = Math.max(1, Math.ceil((row?.total ?? 0) / HISTORY_PAGE));
  const current = Math.min(page, pages - 1);
  const events = await select().where(where).orderBy(desc(applicationEvents.id))
    .limit(HISTORY_PAGE).offset(current * HISTORY_PAGE);
  return { history: events.map(shape), historyPage: current, historyPages: pages };
}

/** Every visible decision, newest first. There are only a few per application. */
export async function getDecisions(viewer: Actor, applicationId: string, facts: ApplicationFacts) {
  const events = await select()
    .where(and(
      visible(viewer, applicationId, facts),
      inArray(applicationEvents.type, ["APPROVED", "REJECTED", "RETURNED"]),
    ))
    .orderBy(desc(applicationEvents.id));
  return events.map(shape);
}
import { and, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { QueueFilter } from "@/lib/review";
import { officeMayDecide } from "@/lib/workflow/state-machine";
import { applicationEvents, applications, stageSubmissions } from "../db/schema";
import { readableStages, receivedIds, stageOf, type Actor, type ApplicationFacts } from "./policy";

const NOTHING = sql`false`;
const DECIDED = { approved: "APPROVED", rejected: "REJECTED", revision: "REVISION_REQUIRED" } as const;

/**
 * An office's queue as a query filter, over `stage_submissions` joined with `applications`.
 * "pending" is `canDecide`: what waits for this office now. The other filters match the
 * latest attempt at its stage by status. Matches nothing for students.
 */
export function queueScope(actor: Actor, filter: QueueFilter = "pending"): SQL {
  const stage = stageOf(actor.role);
  if (!stage) return NOTHING;

  let owned: SQL | undefined;
  if (actor.role === "HOSPITAL") {
    if (!actor.hospitalId) return NOTHING;
    owned = eq(stageSubmissions.hospitalId, actor.hospitalId);
  } else if (actor.role !== "TU_ADMIN") {
    if (!actor.campus) return NOTHING;
    owned = eq(applications.campus, actor.campus);
  }

  const waiting = (["SUBMITTED", "REVISION_REQUIRED"] as const).filter((status) =>
    officeMayDecide(stage, status),
  );
  const matches =
    filter === "pending"
      ? and(
          eq(applications.status, "ACTIVE"),
          eq(applications.currentStage, stage),
          inArray(stageSubmissions.status, waiting),
          isNull(stageSubmissions.invalidatedAt),
        )
      : eq(stageSubmissions.status, DECIDED[filter]);
  return (
    and(
      eq(stageSubmissions.stage, stage),
      matches,
      // A resubmission replaces the attempt it corrects.
      sql`not exists (
        select 1 from ${stageSubmissions} newer
        where newer.application_id = ${stageSubmissions.applicationId}
          and newer.stage = ${stageSubmissions.stage}
          and newer.attempt > ${stageSubmissions.attempt}
      )`,
      owned,
    ) ?? NOTHING
  );
}

/**
 * `canReadEvent` as a filter over `application_events`, so that histories can be paged in the
 * database. A test compares the two for every role. Check `canViewApplication` first.
 */
export function historyScope(actor: Actor, application: ApplicationFacts): SQL | undefined {
  if (actor.role === "HOSPITAL") {
    const ids = receivedIds(actor, application);
    return ids.length ? inArray(applicationEvents.submissionId, ids) : NOTHING;
  }
  const stages = readableStages(actor.role);
  if (!stages) return undefined;
  return or(
    inArray(applicationEvents.stage, stages),
    inArray(sql`${applicationEvents.metadata}->>'returnedTo'`, stages),
  );
}

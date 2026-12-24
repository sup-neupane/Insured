import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { officeMayDecide } from "@/lib/workflow/state-machine";
import { applications, stageSubmissions } from "../db/schema";
import { stageOf, type Actor } from "./policy";

const NOTHING = sql`false`;

/**
 * `canDecide` as a query filter, over `stage_submissions` joined with `applications`:
 * the submissions waiting for this office. Matches nothing for students.
 */
export function queueScope(actor: Actor): SQL {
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
  return (
    and(
      eq(applications.status, "ACTIVE"),
      eq(applications.currentStage, stage),
      eq(stageSubmissions.stage, stage),
      inArray(stageSubmissions.status, waiting),
      isNull(stageSubmissions.invalidatedAt),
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

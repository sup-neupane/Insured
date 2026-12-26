import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Stage } from "@/lib/domain";
import { isPulchowk } from "@/lib/office-forms";

/** The stamp of each office that has one on screen. */
const STAMPS: Partial<Record<Stage, string>> = {
  COLLEGE_ADMIN: "stamp.png",
  CAMPUS_CHIEF: "campus_stamp.png",
  TU: "tu_stamp.png",
};
/** The Campus Chief's stamp names Pulchowk, so another campus gets the plain emblem. */
export const stampFile = (stage: Stage, campus: string | null) =>
  stage === "CAMPUS_CHIEF" && !isPulchowk(campus) ? "stamp.png" : STAMPS[stage] ?? null;

/** An office's stamp, or null if it has none or the file is missing. Not in public/, so only /api/stamp serves it. */
export async function readStamp(stage: Stage, campus: string | null): Promise<Uint8Array | null> {
  const file = stampFile(stage, campus);
  return file ? readFile(path.join(process.cwd(), "assets", file)).catch(() => null) : null;
}

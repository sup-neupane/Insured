import { readFile } from "node:fs/promises";
import path from "node:path";

/** The office stamp, or null if the file is missing. It is not in public/, so only /api/stamp serves it. */
export function readStamp(): Promise<Uint8Array | null> {
  return readFile(path.join(process.cwd(), "assets", "stamp.png")).catch(() => null);
}

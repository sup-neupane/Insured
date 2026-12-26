import { readFile } from "node:fs/promises";
import path from "node:path";
import { apiViewer, fail, fileResponse } from "@/server/http";

/** The printed text of the letter, in layers. See scripts/build-letter-template.ts. */
export async function GET(request: Request) {
  const viewer = await apiViewer(request);
  if (viewer instanceof Response) return viewer;
  const bytes = await readFile(path.join(process.cwd(), "assets", "fsu_letter_template.pdf")).catch(() => null);
  if (!bytes) return fail(404, "assets/fsu_letter_template.pdf is missing on the server.");
  return fileResponse({ body: new Uint8Array(bytes), mimeType: "application/pdf", originalName: "fsu_letter_template.pdf" });
}
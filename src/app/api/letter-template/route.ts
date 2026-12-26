import { readFile } from "node:fs/promises";
import path from "node:path";
import type { OfficeForm } from "@/lib/office-forms";
import { REVIEWS } from "@/lib/review";
import { stageOf } from "@/server/authorization";
import { apiViewer, fail, fileResponse } from "@/server/http";

const OFFICE_TEMPLATES: Record<OfficeForm, string> = {
  CAMPUS: "campus_letter_template.pdf",
  TU: "tu_letter_template.pdf",
  OPD: "opd_ticket_template.pdf",
};

/**
 * The printed parts of a letter: the student's FSU letter, or with `?form=` the one an office fills
 * in, which only that office gets. See scripts/build-letter-template.ts and build-office-templates.ts.
 */
export async function GET(request: Request) {
  const form = new URL(request.url).searchParams.get("form");
  const viewer = await apiViewer(request, form === null);
  if (viewer instanceof Response) return viewer;
  let name = "fsu_letter_template.pdf";
  if (form !== null) {
    const stage = stageOf(viewer.role);
    const own = stage && REVIEWS[stage].form;
    if (!own || own !== form) return fail(403, "Not allowed.");
    name = OFFICE_TEMPLATES[own];
  }
  const bytes = await readFile(path.join(process.cwd(), "assets", name)).catch(() => null);
  if (!bytes) return fail(404, `assets/${name} is missing on the server.`);
  return fileResponse({ body: new Uint8Array(bytes), mimeType: "application/pdf", originalName: name });
}

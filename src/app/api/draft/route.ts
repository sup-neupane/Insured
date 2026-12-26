import { z } from "zod";
import { letterFieldsSchema } from "@/lib/letter";
import { apiViewer, errorResponse, fail, readCapped } from "@/server/http";
import { saveDraft } from "@/server/student/service";

const body = z.object({ fields: letterFieldsSchema, revision: z.number().int().min(0) });

export async function PUT(request: Request) {
  const viewer = await apiViewer(request);
  if (viewer instanceof Response) return viewer;
  try {
    const text = new TextDecoder().decode(await readCapped(request, 500_000));
    const parsed = body.safeParse(parseJson(text));
    if (!parsed.success) return fail(400, "The draft is not valid.");
    const revision = await saveDraft(viewer.id, parsed.data.fields, parsed.data.revision);
    return Response.json({ revision });
  } catch (error) {
    return errorResponse(error);
  }
}
/** Swallows the parser's error, which would quote the letter it failed on into the log. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

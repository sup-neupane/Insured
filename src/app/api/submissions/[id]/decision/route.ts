import { z } from "zod";
import { stampPlacementSchema } from "@/lib/letter";
import { apiViewer, errorResponse, fail, readUploadForm } from "@/server/http";
import { decide, type Decision } from "@/server/review/service";

/** JSON in a form field. */
const placement = z.string().max(500).transform((text, ctx) => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    ctx.addIssue({ code: "custom", message: "Not JSON" });
    return z.NEVER;
  }
}).pipe(stampPlacementSchema);

const fields = z.discriminatedUnion("type", [
  z.object({ type: z.literal("APPROVE"), placement: placement.optional(), sourceId: z.uuid().optional() })
    .refine((form) => !form.placement === !form.sourceId),
  z.object({ type: z.literal("REJECT") }),
  z.object({ type: z.literal("RETURN"), to: z.enum(["STUDENT", "ACADEMIC_WING"]) }),
]);

/**
 * A form with type, to (for RETURN) and comment. APPROVE also needs a file, or a stamp position
 * as `placement` with the id of the previewed document as `sourceId`.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await apiViewer(request, false);
  if (viewer instanceof Response) return viewer;
  try {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, "Not found.");
    const form = await readUploadForm(request);
    const parsed = fields.safeParse(Object.fromEntries(form));
    if (!parsed.success) return fail(400, "The decision is not valid.");

    const comment = String(form.get("comment") ?? "");
    const file = form.get("file");
    const decision: Decision = parsed.data.type === "APPROVE"
      ? {
          type: "APPROVE", comment,
          stamp: parsed.data.placement && { sourceId: parsed.data.sourceId!, placement: parsed.data.placement },
          file: file instanceof File ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null,
        }
      : { ...parsed.data, comment };
    await decide(viewer, id.data, decision);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

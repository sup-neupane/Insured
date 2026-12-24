import { z } from "zod";
import { apiViewer, errorResponse, fail, readUploadForm } from "@/server/http";
import { decide, type Decision } from "@/server/review/service";

const fields = z.discriminatedUnion("type", [
  z.object({ type: z.literal("APPROVE") }),
  z.object({ type: z.literal("REJECT") }),
  z.object({ type: z.literal("RETURN"), to: z.enum(["STUDENT", "ACADEMIC_WING"]) }),
]);

/** A form with type, to (for RETURN), comment and file (for APPROVE). */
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
          file: file instanceof File ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null,
        }
      : { ...parsed.data, comment };
    await decide(viewer, id.data, decision);
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

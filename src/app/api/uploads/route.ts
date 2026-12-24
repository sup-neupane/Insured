import { MAX_FILE_BYTES, UPLOAD_KINDS, type UploadKind } from "@/lib/letter";
import { apiViewer, errorResponse, fail, readCapped } from "@/server/http";
import { saveUpload } from "@/server/student/service";

export async function POST(request: Request) {
  const viewer = await apiViewer(request);
  if (viewer instanceof Response) return viewer;
  try {
    const raw = await readCapped(request, MAX_FILE_BYTES + 64 * 1024);
    const form = await new Response(raw, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
    const kind = form.get("kind") as UploadKind;
    const file = form.get("file");
    if (!UPLOAD_KINDS.includes(kind) || !(file instanceof File)) return fail(400, "Choose a file.");
    await saveUpload(viewer.id, kind, file.name, new Uint8Array(await file.arrayBuffer()));
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
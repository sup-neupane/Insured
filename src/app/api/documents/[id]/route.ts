import { z } from "zod";
import { apiViewer, fail, fileResponse } from "@/server/http";
import { readDocument } from "@/server/student/service";

/** Links that save the file add ?download=1, so the record tells them apart from previews. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await apiViewer(request, false);
  if (viewer instanceof Response) return viewer;
  const id = z.uuid().safeParse((await params).id);
  const purpose = new URL(request.url).searchParams.has("download") ? "download" : "preview";
  const file = id.success ? await readDocument(viewer, id.data, purpose) : null;
  return file ? fileResponse(file) : fail(404, "Not found.");
}
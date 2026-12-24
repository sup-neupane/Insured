import { z } from "zod";
import { apiViewer, fail, fileResponse } from "@/server/http";
import { readUpload } from "@/server/student/service";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await apiViewer(request);
  if (viewer instanceof Response) return viewer;
  const id = z.uuid().safeParse((await params).id);
  const file = id.success ? await readUpload(viewer.id, id.data) : null;
  return file ? fileResponse(file) : fail(404, "Not found.");
}
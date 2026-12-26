import { stageOf } from "@/server/authorization";
import { apiViewer, fail, fileResponse } from "@/server/http";
import { readStamp, stampFile } from "@/server/stamp";

/** Each office gets only its own stamp, and offices without one get none. */
export async function GET(request: Request) {
  const viewer = await apiViewer(request, false);
  if (viewer instanceof Response) return viewer;
  const stage = stageOf(viewer.role);
  const name = stage && stampFile(stage, viewer.campus);
  if (!name) return fail(403, "Not allowed.");
  const bytes = await readStamp(stage, viewer.campus);
  if (!bytes) return fail(404, `assets/${name} is missing on the server.`);
  return fileResponse({ body: new Uint8Array(bytes), mimeType: "image/png", originalName: name });
}

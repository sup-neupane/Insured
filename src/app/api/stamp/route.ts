import { REVIEWS } from "@/lib/review";
import { stageOf } from "@/server/authorization";
import { apiViewer, fail, fileResponse } from "@/server/http";
import { readStamp } from "@/server/stamp";

/** Only for the offices that place the stamp. */
export async function GET(request: Request) {
  const viewer = await apiViewer(request, false);
  if (viewer instanceof Response) return viewer;
  const stage = stageOf(viewer.role);
  if (!stage || !REVIEWS[stage].stamp) return fail(403, "Not allowed.");
  const bytes = await readStamp();
  if (!bytes) return fail(404, "assets/stamp.png is missing on the server.");
  return fileResponse({ body: new Uint8Array(bytes), mimeType: "image/png", originalName: "stamp.png" });
}

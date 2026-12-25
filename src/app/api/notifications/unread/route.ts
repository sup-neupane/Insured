import { apiViewer, errorResponse } from "@/server/http";
import { countUnreadNotifications } from "@/server/queries";

export async function GET(request: Request) {
  try {
    const viewer = await apiViewer(request, false);
    if (viewer instanceof Response) return viewer;
    const unread = await countUnreadNotifications(viewer.id);
    return Response.json({ unread }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
import "server-only";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { findViewer, SESSION_COOKIE, type Viewer } from "../auth/sessions";
import { canOpenPage, type ProtectedPage } from "./policy";

export * from "./policy";
export { historyScope, queueScope } from "./scope";
export type { Viewer };

/** The logged-in user or null, read once per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? findViewer(token) : null;
});

/**
 * For any logged-in user, including one who still has a temporary password. Only the
 * change-password page and its action should use this; everything else uses `requirePage`.
 */
export async function requireLogin(): Promise<Viewer> {
  return (await getViewer()) ?? redirect("/login");
}

/** Guards a page, and any action that belongs to it. */
export async function requirePage(page: ProtectedPage): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login?next=${encodeURIComponent(page)}`);
  if (viewer.mustChangePassword) redirect("/change-password");
  if (!canOpenPage(viewer.role, page)) forbidden();
  return viewer;
}

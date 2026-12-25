"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { DASHBOARDS, requirePage } from "@/server/authorization";
import { markNotificationsRead, openNotificationFor } from "@/server/queries";

export async function markAllRead() {
  const viewer = await requirePage("/notifications");
  await markNotificationsRead(viewer.id);
  revalidatePath("/notifications");
}

/** Marks one notification read and goes to what it is about. */
export async function openNotification(form: FormData) {
  const viewer = await requirePage("/notifications");
  const id = z.uuid().safeParse(form.get("id"));
  const found = id.success ? await openNotificationFor(viewer.id, id.data) : null;
  if (!found) redirect("/notifications");
  const dashboard = DASHBOARDS[viewer.role];
  redirect(found.applicationId ? `${dashboard}?id=${found.applicationId}` : dashboard);
}

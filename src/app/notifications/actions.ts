"use server";

import { revalidatePath } from "next/cache";
import { requirePage } from "@/server/authorization";
import { markNotificationsRead } from "@/server/queries";

export async function markAllRead() {
  const viewer = await requirePage("/notifications");
  await markNotificationsRead(viewer.id);
  revalidatePath("/notifications");
}

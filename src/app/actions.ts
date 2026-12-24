"use server";

import { redirect } from "next/navigation";
import { endSession } from "@/server/auth/session-cookie";

export async function logout() {
  await endSession();
  redirect("/login?notice=logged-out");
}

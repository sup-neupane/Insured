import { redirect } from "next/navigation";
import { DASHBOARDS, requirePage } from "@/server/authorization";

/** "Admin" in the header: sends each admin role to its own dashboard. */
export default async function AdminPage() {
  const viewer = await requirePage("/admin");
  redirect(DASHBOARDS[viewer.role]);
}

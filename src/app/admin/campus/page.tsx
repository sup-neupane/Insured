import type { Metadata } from "next";
import { OfficeDashboard } from "@/components/office-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Campus Admin" };

export default async function CampusAdminPage() {
  const viewer = await requirePage("/admin/campus");
  return (
    <OfficeDashboard
      viewer={viewer}
      title="Campus Admin"
      emptyText="Letters from students show up here, ready to stamp."
    />
  );
}

import type { Metadata } from "next";
import { OfficeDashboard } from "@/components/office-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "TU Admin" };

export default async function TuAdminPage() {
  const viewer = await requirePage("/admin/tu");
  return (
    <OfficeDashboard
      viewer={viewer}
      title="TU Admin"
      emptyText="Signed campus letters show up here after students submit them."
    />
  );
}

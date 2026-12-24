import type { Metadata } from "next";
import { OfficeDashboard } from "@/components/office-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Campus Chief" };

export default async function CampusChiefPage() {
  const viewer = await requirePage("/admin/campus-chief");
  return (
    <OfficeDashboard
      viewer={viewer}
      title="Campus Chief"
      emptyText="Campus letters show up here after Academic Wing prepares them."
    />
  );
}

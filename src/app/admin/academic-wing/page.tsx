import type { Metadata } from "next";
import { OfficeDashboard } from "@/components/office-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Academic Wing" };

export default async function AcademicWingPage() {
  const viewer = await requirePage("/admin/academic-wing");
  return (
    <OfficeDashboard
      viewer={viewer}
      title="Academic Wing"
      emptyText="Applications show up here after Campus Admin stamps the letter."
    />
  );
}

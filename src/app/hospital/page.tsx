import type { Metadata } from "next";
import { OfficeDashboard } from "@/components/office-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Hospital portal" };

export default async function HospitalPage() {
  const viewer = await requirePage("/hospital");
  return (
    <OfficeDashboard
      viewer={viewer}
      title="Hospital portal"
      emptyText="Students show up here after they send their TU letter and medical tests."
    />
  );
}

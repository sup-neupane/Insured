import type { Metadata } from "next";
import { ReviewDashboard } from "@/components/review/review-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Campus Admin" };

export default async function CampusAdminPage({ searchParams }: PageProps<"/admin/campus">) {
  const viewer = await requirePage("/admin/campus");
  return <ReviewDashboard viewer={viewer} query={await searchParams} />;
}

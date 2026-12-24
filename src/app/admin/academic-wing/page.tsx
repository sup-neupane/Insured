import type { Metadata } from "next";
import { ReviewDashboard } from "@/components/review/review-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Academic Wing" };

export default async function AcademicWingPage({ searchParams }: PageProps<"/admin/academic-wing">) {
  const viewer = await requirePage("/admin/academic-wing");
  return <ReviewDashboard viewer={viewer} query={await searchParams} />;
}

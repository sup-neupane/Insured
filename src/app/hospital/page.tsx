import type { Metadata } from "next";
import { ReviewDashboard } from "@/components/review/review-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Hospital portal" };

export default async function HospitalPage({ searchParams }: PageProps<"/hospital">) {
  const viewer = await requirePage("/hospital");
  return <ReviewDashboard viewer={viewer} query={await searchParams} />;
}

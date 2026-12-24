import type { Metadata } from "next";
import { ReviewDashboard } from "@/components/review/review-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "Campus Chief" };

export default async function CampusChiefPage({ searchParams }: PageProps<"/admin/campus-chief">) {
  const viewer = await requirePage("/admin/campus-chief");
  return <ReviewDashboard viewer={viewer} query={await searchParams} />;
}

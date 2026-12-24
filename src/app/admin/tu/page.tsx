import type { Metadata } from "next";
import { ReviewDashboard } from "@/components/review/review-dashboard";
import { requirePage } from "@/server/authorization";

export const metadata: Metadata = { title: "TU Admin" };

export default async function TuAdminPage({ searchParams }: PageProps<"/admin/tu">) {
  const viewer = await requirePage("/admin/tu");
  return <ReviewDashboard viewer={viewer} query={await searchParams} />;
}

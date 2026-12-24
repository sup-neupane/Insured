import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalBar } from "@/components/portal-bar";
import { requirePage } from "@/server/authorization";
import { canEdit, getUploads } from "@/server/student/service";
import { SubmitForm } from "./submit-form";

export const metadata: Metadata = { title: "Upload and submit" };

export default async function SubmitPage() {
  const viewer = await requirePage("/student");
  if (!(await canEdit(viewer.id))) redirect("/student");
  const uploads = (await getUploads(viewer.id)).map(({ id, kind, originalName, mimeType }) => ({
    id, kind, originalName, mimeType,
  }));
  return (
    <>
      <PortalBar viewer={viewer} title="Upload and submit" page="dashboard" />
      <SubmitForm uploads={uploads} />
    </>
  );
}
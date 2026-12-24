import type { Metadata } from "next";
import { LetterEditor } from "@/components/letter/editor";
import { PortalBar } from "@/components/portal-bar";
import { requirePage } from "@/server/authorization";
import { canEdit, getDraft } from "@/server/student/service";

export const metadata: Metadata = { title: "FSU letter" };

export default async function LetterPage() {
  const viewer = await requirePage("/student");
  const [draft, editable] = await Promise.all([getDraft(viewer.id), canEdit(viewer.id)]);
  return (
    <>
      <PortalBar viewer={viewer} title="FSU letter" page="dashboard" />
      <LetterEditor initial={draft.boxes} initialRevision={draft.revision} readOnly={!editable} />
    </>
  );
}
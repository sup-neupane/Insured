import type { Metadata } from "next";
import { LetterForm } from "@/components/letter/form";
import { PortalBar } from "@/components/portal-bar";
import { EMPTY_LETTER } from "@/lib/letter";
import { requirePage } from "@/server/authorization";
import { canEdit, getDraft } from "@/server/student/service";

export const metadata: Metadata = { title: "FSU letter" };

export default async function LetterPage() {
  const viewer = await requirePage("/student");
  const [draft, editable] = await Promise.all([getDraft(viewer.id), canEdit(viewer.id)]);
  return (
    <>
      <PortalBar viewer={viewer} title="FSU letter" page="dashboard" />
      <LetterForm
        initial={draft.fields ?? { ...EMPTY_LETTER, name: viewer.fullName }}
        initialRevision={draft.revision}
        readOnly={!editable}
      />
    </>
  );
}
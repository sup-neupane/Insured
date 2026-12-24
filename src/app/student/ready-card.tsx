import type { ReactNode } from "react";
import { Card } from "@/components/card";
import type { DocumentKind } from "@/lib/domain";

/** The files an office issues for the student, latest stage first. */
const READY = [
  { kind: "APPROVAL_SLIP", title: "Your approval slip is ready", label: "Download approval slip" },
  { kind: "TU_LETTER", title: "Your TU letter is ready", label: "Download TU letter" },
  { kind: "SIGNED_CAMPUS_LETTER", title: "Your signed campus letter is ready", label: "Download signed letter" },
] as const satisfies { kind: DocumentKind; title: string; label: string }[];

type Item = { id: string; kind: DocumentKind; originalName: string; current: boolean };

/** The newest file issued for the student. Children are the next step with it. */
export function ReadyCard({ files, children }: { files: Item[]; children?: ReactNode }) {
  for (const { kind, title, label } of READY) {
    const file = files.find((item) => item.kind === kind && item.current);
    if (!file) continue;
    return (
      <Card className="stack">
        <h3>{title}</h3>
        <div>
          <a className="btn" href={`/api/documents/${file.id}?download=1`} download={file.originalName}>{label}</a>
        </div>
        {children}
      </Card>
    );
  }
  return null;
}

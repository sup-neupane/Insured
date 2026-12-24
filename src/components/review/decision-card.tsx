"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FilePreview } from "@/components/file-preview";
import { DOCUMENT_LABELS, type DocumentKind, type Stage } from "@/lib/domain";
import { MAX_COMMENT, REVIEWS } from "@/lib/review";
import { RETURN_TARGETS, type ReturnTarget } from "@/lib/workflow/state-machine";
import { StudentDetails, type StudentSummary } from "./student-details";

type Step =
  | { type: "CHOOSE" }
  | { type: "APPROVE"; file: File; url: string }
  | { type: "REJECT" }
  | { type: "RETURN"; to: ReturnTarget };

const RETURN_LABELS: Record<ReturnTarget, string> = {
  STUDENT: "Request revision",
  ACADEMIC_WING: "Return to Academic Wing",
};
/** A document label inside a sentence. Keeps abbreviations such as FSU. */
const inline = (kind: DocumentKind) => DOCUMENT_LABELS[kind].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const NOTICE = { APPROVE: "approved", REJECT: "rejected", RETURN: "returned" };

type Props = { submissionId: string; stage: Stage; student: StudentSummary; download: { id: string; name: string } | null };

/** Approve, reject or return. Give it a `key` of the submission so each one starts fresh. */
export function DecisionCard({ submissionId, stage, student, download }: Props) {
  const { input, output, task, approveLabel } = REVIEWS[stage];
  const router = useRouter();
  const pathname = usePathname();
  const [step, setStep] = useState<Step>({ type: "CHOOSE" });
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const url = step.type === "APPROVE" ? step.url : null;
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  function go(next: Step) {
    setError("");
    setStep(next);
  }

  async function send(decision: Exclude<Step, { type: "CHOOSE" }>) {
    setBusy(true);
    setError("");
    const body = new FormData();
    body.set("type", decision.type);
    body.set("comment", comment);
    if (decision.type === "RETURN") body.set("to", decision.to);
    if (decision.type === "APPROVE") body.set("file", decision.file);
    try {
      const response = await fetch(`/api/submissions/${submissionId}/decision`, { method: "POST", body });
      if (response.ok) {
        router.push(`${pathname}?notice=${NOTICE[decision.type]}&after=${submissionId}`);
        router.refresh();
        return; // Stay busy until the next page replaces this card.
      }
      setError((await response.json()).error);
    } catch {
      setError("Could not send the decision. Check your connection and reload before trying again.");
    }
    setBusy(false);
  }

  const alert = error && <p className="error" role="alert">{error}</p>;

  if (step.type === "CHOOSE") {
    return (
      <Card className="stack">
        <div>
          <h3 style={{ marginBottom: 6 }}>Next: upload the {inline(output)}</h3>
          <p className="soft">{task}</p>
        </div>
        <div className="row">
          {download && (
            <a className="btn" href={`/api/documents/${download.id}?download=1`} download={download.name}>
              Download {inline(input)}
            </a>
          )}
        </div>
        <label>
          {DOCUMENT_LABELS[output]}
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) go({ type: "APPROVE", file, url: URL.createObjectURL(file) });
            }}
          />
        </label>
        <p className="soft">PDF, JPG or PNG, up to 10 MB. You can check the file before approving.</p>
        <div className="row">
          {RETURN_TARGETS[stage].map((to) => (
            <Button key={to} onClick={() => go({ type: "RETURN", to })}>{RETURN_LABELS[to]}</Button>
          ))}
          <Button onClick={() => go({ type: "REJECT" })}>Reject</Button>
        </div>
      </Card>
    );
  }

  const approving = step.type === "APPROVE";
  const title = approving
    ? "Check the file before approving"
    : step.type === "REJECT" ? "Reject this application" : RETURN_LABELS[step.to];

  return (
    <Card>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void send(step);
        }}
      >
        <h3>{title}</h3>
        {approving ? (
          <div className="two">
            <StudentDetails student={student} />
            <div>
              <b>{DOCUMENT_LABELS[output]}</b>
              <p className="soft" style={{ overflowWrap: "anywhere" }}>{step.file.name}</p>
              <FilePreview key={step.url} url={step.url} mimeType={step.file.type} name={step.file.name} />
            </div>
          </div>
        ) : (
          <StudentDetails student={student} />
        )}
        <label>
          {approving ? "Comment (optional)" : "Comment"}
          <textarea
            rows={3}
            maxLength={MAX_COMMENT}
            required={!approving}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
        <p className="soft">The student can read this comment.</p>
        {alert}
        <div className="row">
          <Button primary disabled={busy || (!approving && !comment.trim())}>
            {approving ? approveLabel : step.type === "REJECT" ? "Reject" : RETURN_LABELS[step.to]}
          </Button>
          <Button type="button" disabled={busy} onClick={() => go({ type: "CHOOSE" })}>
            {approving ? "Choose another file" : "Cancel"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

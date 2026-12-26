"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { FilePreview } from "@/components/file-preview";
import { DOCUMENT_LABELS, type DocumentKind, type Stage } from "@/lib/domain";
import type { StampPlacement } from "@/lib/letter";
import { initialValues, type OfficeForm } from "@/lib/office-forms";
import type { Signature } from "@/lib/pdf/stamp";
import { MAX_COMMENT, REVIEWS } from "@/lib/review";
import { RETURN_TARGETS, type ReturnTarget } from "@/lib/workflow/state-machine";
import type { StampSource } from "./stamp-placer";
import { StudentDetails, type StudentSummary } from "./student-details";

// Loaded when an officer opens it, because it brings the PDF writer along.
const StampPlacer = dynamic(() => import("./stamp-placer").then((module) => module.StampPlacer), {
  loading: () => <p className="soft" role="status">Loading the letter and the stamp</p>,
});

const OfficeLetterForm = dynamic(() => import("./office-letter-form").then((module) => module.OfficeLetterForm), {
  loading: () => <p className="soft" role="status">Loading the form</p>,
});

/** What an office's own paper is called when it is filled in on screen. */
const FORM_LABELS: Record<OfficeForm, string> = { CAMPUS: "campus letter", TU: "TU letter", OPD: "OPD ticket" };

type Step =
  | { type: "CHOOSE" }
  | { type: "STAMP" }
  | { type: "FILL" }
  | { type: "APPROVE"; file: File; url: string; filled?: boolean }
  | { type: "REJECT" }
  | { type: "RETURN"; to: ReturnTarget };

type Sent = Exclude<Step, { type: "CHOOSE" | "STAMP" | "FILL" }> | { type: "APPROVE"; placement: StampPlacement; signature?: Signature };

const RETURN_LABELS: Record<ReturnTarget, string> = {
  STUDENT: "Request revision",
  ACADEMIC_WING: "Return to Academic Wing",
};
/** A document label inside a sentence. Keeps abbreviations such as FSU. */
const inline = (kind: DocumentKind) => DOCUMENT_LABELS[kind].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const NOTICE = { APPROVE: "approved", REJECT: "rejected", RETURN: "returned" };

type Props = {
  submissionId: string;
  stage: Stage;
  student: StudentSummary;
  /** The document the office works from. */
  source: StampSource | null;
  idCard: { id: string; name: string } | null;
  /** The form this office may fill in instead of uploading its paper. */
  form: OfficeForm | null;
  /** The tests the student asked a hospital for. */
  tests: string[];
};

/** Approve, reject or return. Give it a `key` of the submission so each one starts fresh. */
export function DecisionCard({ submissionId, stage, student, source, idCard, form, tests }: Props) {
  const { input, output, task, approveLabel, stamp } = REVIEWS[stage];
  const router = useRouter();
  const pathname = usePathname();
  const [step, setStep] = useState<Step>({ type: "CHOOSE" });
  // Kept here, so that going back from the check loses nothing.
  const [values, setValues] = useState(() => form && initialValues(form, student, tests));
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

  async function send(decision: Sent) {
    setBusy(true);
    setError("");
    const body = new FormData();
    body.set("type", decision.type);
    body.set("comment", comment);
    if (decision.type === "RETURN") body.set("to", decision.to);
    if ("file" in decision) body.set("file", decision.file);
    if ("placement" in decision) {
      body.set("placement", JSON.stringify(decision.placement));
      body.set("sourceId", source!.id);
      if (decision.signature) {
        body.set("signature", new File([decision.signature.image as BlobPart], "signature.png", { type: "image/png" }));
        body.set("signaturePlacement", JSON.stringify(decision.signature.placement));
      }
    }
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
  const commentField = (required: boolean) => (
    <>
      <label>
        {required ? "Comment" : "Comment (optional)"}
        <textarea
          rows={3}
          maxLength={MAX_COMMENT}
          required={required}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      <p className="soft">The student can read this comment.</p>
      {alert}
    </>
  );

  if (step.type === "CHOOSE") {
    return (
      <Card className="stack">
        <div>
          <h3 style={{ marginBottom: 6 }}>Next: {stamp ? (stamp.signature ? "sign and stamp" : "stamp") : form ? "prepare" : "upload"} the {inline(stamp ? input : output)}</h3>
          <p className="soft">{task}</p>
        </div>
        <div className="row">
          {stamp && <Button primary disabled={!source} onClick={() => go({ type: "STAMP" })}>Approve</Button>}
          {form && <Button primary onClick={() => go({ type: "FILL" })}>Fill in the {FORM_LABELS[form]}</Button>}
          {source && (
            <a className="btn" href={`/api/documents/${source.id}?download=1`} download={source.name}>
              Download {inline(input)}
            </a>
          )}
          {idCard && (
            <a className="btn" href={`/api/documents/${idCard.id}?download=1`} download={idCard.name}>
              Download {inline("STUDENT_ID")}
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
        <p className="soft">{form && "Or upload your own. "}PDF, JPG or PNG, up to 10 MB. You can check the file before approving.</p>
        <div className="row">
          {RETURN_TARGETS[stage].map((to) => (
            <Button key={to} onClick={() => go({ type: "RETURN", to })}>{RETURN_LABELS[to]}</Button>
          ))}
          <Button onClick={() => go({ type: "REJECT" })}>Reject</Button>
        </div>
      </Card>
    );
  }

  if (step.type === "STAMP") {
    return (
      <Card>
        <StampPlacer
          source={source!}
          corner={stamp!.corner}
          busy={busy}
          signs={stamp!.signature}
          onConfirm={(placement, signature) => void send({ type: "APPROVE", placement, signature })}
          onCancel={() => go({ type: "CHOOSE" })}
        >
          {commentField(false)}
        </StampPlacer>
      </Card>
    );
  }

  if (step.type === "FILL") {
    return (
      <Card>
        <OfficeLetterForm
          form={form!}
          title={`Fill in the ${FORM_LABELS[form!]}`}
          values={values!}
          onChange={(change) => setValues((all) => all && change(all))}
          onDone={(file) => go({ type: "APPROVE", file, url: URL.createObjectURL(file), filled: true })}
          onCancel={() => go({ type: "CHOOSE" })}
        />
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
        {commentField(!approving)}
        <div className="row">
          <Button primary disabled={busy || (!approving && !comment.trim())}>
            {approving ? approveLabel : step.type === "REJECT" ? "Reject" : RETURN_LABELS[step.to]}
          </Button>
          <Button type="button" disabled={busy} onClick={() => go({ type: approving && step.filled ? "FILL" : "CHOOSE" })}>
            {!approving ? "Cancel" : step.filled ? "Back to the form" : "Choose another file"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

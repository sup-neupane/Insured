import type { Metadata } from "next";
import { AccountCard } from "@/components/account-card";
import { ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { PortalBar } from "@/components/portal-bar";
import { Tag } from "@/components/tag";
import { DocumentList } from "@/components/review/document-list";
import { describe, HistoryTable } from "@/components/review/history-table";
import { StatusTag } from "@/components/status-tag";
import { STAGE_LABELS, STAGES, STATUS_LABELS } from "@/lib/domain";
import { studentMaySubmit } from "@/lib/workflow/state-machine";
import { requirePage } from "@/server/authorization";
import { canEdit, getDashboard } from "@/server/student/service";
import { ResubmitForm } from "./resubmit-form";

export const metadata: Metadata = { title: "My application" };

export default async function StudentPage() {
  const viewer = await requirePage("/student");
  const [data, editable] = await Promise.all([getDashboard(viewer), canEdit(viewer.id)]);
  const done = data ? STAGES.filter((s) => data.state.stages[s].status === "APPROVED").length : 0;

  const active = data?.application.status === "ACTIVE" ? data : null;
  const stage = active?.state.currentStage;
  const status = active && active.state.stages[active.state.currentStage].status;
  const yourTurn = Boolean(stage && status && studentMaySubmit(stage, status));
  const refusal = yourTurn && status !== "DRAFT"
    ? active!.history.find(({ type }) => type === "REJECTED" || type === "RETURNED")
    : undefined;
  const signed = data?.files.find((file) => file.kind === "SIGNED_CAMPUS_LETTER" && file.current);

  return (
    <>
      <PortalBar viewer={viewer} title="My application" page="dashboard" />
      <div className="two">
        <div className="stack">
          <AccountCard viewer={viewer} />
          {refusal && (
            <Card>
              <h3 style={{ marginBottom: 8 }}>{describe(refusal)}</h3>
              <p style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{refusal.comment}</p>
              {editable && (
                <p className="soft" style={{ marginTop: 8 }}>
                  Your letter is saved. Correct it, download it, then upload it with your student ID card.
                </p>
              )}
            </Card>
          )}
          {signed && (
            <Card className="stack">
              <h3>Your signed campus letter is ready</h3>
              <div>
                <a className="btn pri" href={`/api/documents/${signed.id}`} download={signed.originalName}>
                  Download signed letter
                </a>
              </div>
            </Card>
          )}
          {status === "REJECTED" && (stage === "ACADEMIC_WING" || stage === "CAMPUS_CHIEF") && (
            <ResubmitForm office={STAGE_LABELS[stage]} />
          )}
          {editable && (
            <div className="row">
              <ButtonLink href="/student/letter">{refusal ? "Correct FSU letter" : "Write FSU letter"}</ButtonLink>
              <ButtonLink primary href="/student/submit">Upload and submit</ButtonLink>
            </div>
          )}
        </div>
        {data ? (
          <Card>
            <div className="row sp">
              <h3>
                {data.application.status === "COMPLETED"
                  ? "Completed"
                  : yourTurn ? "Waiting for you" : `With ${STAGE_LABELS[data.state.currentStage]}`}
              </h3>
              <StatusTag status={data.state.stages[data.state.currentStage].status} />
            </div>
            <p style={{ margin: "14px 0 8px" }}><b>{done} of {STAGES.length} stages done</b></p>
            <div className="bar" style={{ marginBottom: 18 }}>
              <i style={{ width: `${(done / STAGES.length) * 100}%` }} />
            </div>
            <ol className="steps">
              {STAGES.map((stage, i) => {
                const { status } = data.state.stages[stage];
                const ok = status === "APPROVED";
                const now = data.application.status === "ACTIVE" && data.state.currentStage === stage;
                return (
                  <li key={stage} className={ok ? "ok" : now ? "now" : undefined}>
                    <span className="dot">{ok ? "✓" : i + 1}</span>
                    <span>
                      <b>{STAGE_LABELS[stage]}</b>
                      <small>{STATUS_LABELS[status]}</small>
                    </span>
                    {now && <Tag>Current</Tag>}
                  </li>
                );
              })}
            </ol>
          </Card>
        ) : (
          <EmptyState title="No application yet">
            Your insurance application and its progress will show up here.
          </EmptyState>
        )}
      </div>
      {data && (
        <div className="two" style={{ marginTop: 20 }}>
          <DocumentList files={data.files} />
          <HistoryTable events={data.history} />
        </div>
      )}
    </>
  );
}
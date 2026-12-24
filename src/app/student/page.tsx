import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { AccountCard } from "@/components/account-card";
import { ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { PortalBar } from "@/components/portal-bar";
import { Tag } from "@/components/tag";
import { DocumentList } from "@/components/review/document-list";
import { describe, HistoryTable } from "@/components/review/history-table";
import { RequestDetails } from "@/components/review/request-details";
import { StatusTag } from "@/components/status-tag";
import { STAGE_LABELS, STAGES, STATUS_LABELS } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { studentMaySubmit } from "@/lib/workflow/state-machine";
import { requirePage } from "@/server/authorization";
import { canEdit, getDashboard } from "@/server/student/service";
import { ReadyCard } from "./ready-card";
import { ResubmitForm } from "./resubmit-form";
import { SendToTuForm } from "./send-to-tu-form";

export const metadata: Metadata = { title: "My application" };

const idSchema = z.uuid().optional().catch(undefined);

export default async function StudentPage({ searchParams }: PageProps<"/student">) {
  const viewer = await requirePage("/student");
  const id = idSchema.parse((await searchParams).id);
  const [data, mayEdit] = await Promise.all([getDashboard(viewer, id), canEdit(viewer.id)]);
  // An earlier application is only for reading.
  const latest = data ? data.application.id === data.applications[0]!.id : !id;
  const editable = mayEdit && latest;
  const done = data ? STAGES.filter((s) => data.state.stages[s].status === "APPROVED").length : 0;

  const active = data?.application.status === "ACTIVE" ? data : null;
  const stage = active?.state.currentStage;
  const status = active && active.state.stages[active.state.currentStage].status;
  const yourTurn = Boolean(stage && status && studentMaySubmit(stage, status));
  const refusal = yourTurn && status !== "DRAFT"
    ? active!.history.find(({ type }) => type === "REJECTED" || type === "RETURNED")
    : undefined;
  const completed = data?.application.status === "COMPLETED";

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
          {data && (
            <ReadyCard files={data.files}>
              {stage === "TU" && status === "DRAFT" && <SendToTuForm />}
              {stage === "HOSPITAL" && yourTurn && (
                <div>
                  <ButtonLink primary href="/student/request">
                    {refusal ? "Correct medical tests" : "Request medical tests"}
                  </ButtonLink>
                </div>
              )}
            </ReadyCard>
          )}
          {refusal && stage && stage !== "COLLEGE_ADMIN" && stage !== "HOSPITAL" && (
            <ResubmitForm office={STAGE_LABELS[stage]} />
          )}
          {editable && completed && (
            <p className="soft">This application is complete. You can start a new one with your saved letter.</p>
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
                {completed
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
        ) : id ? (
          <EmptyState title="Application not found">It is not one of yours.</EmptyState>
        ) : (
          <EmptyState title="No application yet">
            Your insurance application and its progress will show up here.
          </EmptyState>
        )}
      </div>
      {data && (
        <div className="two" style={{ marginTop: 20 }}>
          <div className="stack">
            {data.request && <RequestDetails request={data.request} />}
            <DocumentList files={data.files} />
            {data.applications.length > 1 && (
              <section>
                <h3 style={{ marginBottom: 10 }}>Your applications</h3>
                {data.applications.map((application) => {
                  const shown = application.id === data.application.id;
                  return (
                    <Link
                      key={application.id}
                      className={shown ? "item on" : "item"}
                      aria-current={shown ? "true" : undefined}
                      href={`/student?id=${application.id}`}
                    >
                      <span className="row sp">
                        <b>Started {formatDate(application.createdAt)}</b>
                        <Tag>{application.status === "COMPLETED" ? "Completed" : "Active"}</Tag>
                      </span>
                    </Link>
                  );
                })}
              </section>
            )}
          </div>
          <HistoryTable events={data.history} />
        </div>
      )}
    </>
  );
}
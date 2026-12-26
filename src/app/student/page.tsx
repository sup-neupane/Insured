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
import { STAGE_LABELS } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { studentMaySubmit } from "@/lib/workflow/state-machine";
import { requirePage } from "@/server/authorization";
import { canEdit, getDashboard } from "@/server/student/service";
import { InsuranceSection } from "./insurance-section";
import { Journey } from "./journey";
import { ReadyCard } from "./ready-card";
import { ResubmitForm } from "./resubmit-form";
import { SendToTuForm } from "./send-to-tu-form";

export const metadata: Metadata = { title: "My application" };

const querySchema = z.object({
  id: z.uuid().optional().catch(undefined),
  history: z.coerce.number().int().min(0).max(10_000).catch(0),
});

export default async function StudentPage({ searchParams }: PageProps<"/student">) {
  const viewer = await requirePage("/student");
  const { id, history } = querySchema.parse(await searchParams);
  const [data, mayEdit] = await Promise.all([getDashboard(viewer, id, history), canEdit(viewer.id)]);
  // An earlier application is only for reading.
  const latest = data ? data.application.id === data.applications[0]!.id : !id;
  const editable = mayEdit && latest;

  const active = data?.application.status === "ACTIVE" ? data : null;
  const stage = active?.state.currentStage;
  const status = active && active.state.stages[active.state.currentStage].status;
  const yourTurn = Boolean(stage && status && studentMaySubmit(stage, status));
  const refusal = yourTurn && status !== "DRAFT"
    ? active!.decisions.find(({ type }) => type === "REJECTED" || type === "RETURNED")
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
              {/* Only applications from before Campus Chief's approval went to TU by itself. */}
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
        {!data && id ? (
          <EmptyState title="Application not found">It is not one of yours.</EmptyState>
        ) : (
          <Journey state={data?.state ?? null} decisions={data?.decisions} />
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
          <HistoryTable
            events={data.history}
            page={data.historyPage}
            pages={data.historyPages}
            href={(page) => `/student?id=${data.application.id}&history=${page}`}
          />
        </div>
      )}
      <InsuranceSection />
    </>
  );
}
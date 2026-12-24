import type { Metadata } from "next";
import { AccountCard } from "@/components/account-card";
import { ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { PortalBar } from "@/components/portal-bar";
import { Tag } from "@/components/tag";
import { STAGE_LABELS, STAGES, STATUS_LABELS } from "@/lib/domain";
import { requirePage } from "@/server/authorization";
import { canEdit, getDashboard } from "@/server/student/service";

export const metadata: Metadata = { title: "My application" };

const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kathmandu",
});
const KIND: Record<string, string> = { FSU_LETTER: "FSU letter", STUDENT_ID: "Student ID card" };

export default async function StudentPage() {
  const viewer = await requirePage("/student");
  const [data, editable] = await Promise.all([getDashboard(viewer.id), canEdit(viewer.id)]);
  const done = data ? STAGES.filter((s) => data.state.stages[s].status === "APPROVED").length : 0;

  return (
    <>
      <PortalBar viewer={viewer} title="My application" page="dashboard" />
      <div className="two">
        <div className="stack">
          <AccountCard viewer={viewer} />
          {editable && (
            <div className="row">
              <ButtonLink href="/student/letter">Write FSU letter</ButtonLink>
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
                  : `With ${STAGE_LABELS[data.state.currentStage]}`}
              </h3>
              <Tag>{STATUS_LABELS[data.state.stages[data.state.currentStage].status]}</Tag>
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
          <div>
            <h3 style={{ marginBottom: 10 }}>Documents</h3>
            {data.files.map((file) => (
              <a className="item" key={file.id} href={`/api/documents/${file.id}`} download={file.originalName}>
                <b>{KIND[file.kind] ?? file.kind}</b>
                <br />
                <span className="soft">{file.originalName}, {date.format(file.createdAt)}</span>
              </a>
            ))}
          </div>
          <div>
            <h3 style={{ marginBottom: 10 }}>History</h3>
            {data.history.map((event) => (
              <div className="item" key={event.id}>
                <b>{event.type.charAt(0) + event.type.slice(1).toLowerCase()}</b>
                <br />
                <span className="soft">{STAGE_LABELS[event.stage]}, {date.format(event.createdAt)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
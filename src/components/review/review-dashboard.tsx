import Link from "next/link";
import { z } from "zod";
import { AccountCard } from "@/components/account-card";
import { ButtonLink } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { FilePreview } from "@/components/file-preview";
import { PortalBar } from "@/components/portal-bar";
import { StatusTag } from "@/components/status-tag";
import { Tag } from "@/components/tag";
import { DOCUMENT_LABELS, STAGE_LABELS, type Stage } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { officeForm } from "@/lib/office-forms";
import { FILTER_LABELS, QUEUE_FILTERS, REVIEWS } from "@/lib/review";
import { DASHBOARDS, stageOf, type Viewer } from "@/server/authorization";
import { countPending, getQueue, QUEUE_PAGE } from "@/server/queries";
import { getReview } from "@/server/review/service";
import { DecisionCard } from "./decision-card";
import { DocumentList } from "./document-list";
import { HistoryTable } from "./history-table";
import { RequestDetails } from "./request-details";
import { StudentDetails } from "./student-details";

const querySchema = z.object({
  filter: z.enum(QUEUE_FILTERS).catch("pending"),
  page: z.coerce.number().int().min(0).max(10_000).catch(0),
  id: z.uuid().optional().catch(undefined),
  history: z.coerce.number().int().min(0).max(10_000).catch(0),
});

/** The whole workspace of an office: filters, queue and the selected application. */
export async function ReviewDashboard({
  viewer,
  query,
}: {
  viewer: Viewer;
  query: Record<string, string | string[] | undefined>;
}) {
  const stage = stageOf(viewer.role)!;
  const { title, emptyText, queueNote } = REVIEWS[stage];
  const { filter, page, id, history } = querySchema.parse(query);
  const [rows, pending] = await Promise.all([getQueue(viewer, filter, page), countPending(viewer)]);
  const queue = rows.slice(0, QUEUE_PAGE);
  const selected = id ?? queue[0]?.applicationId;
  const review = selected ? await getReview(viewer, selected, history) : null;

  const href = (next: { filter?: string; page?: number; id?: string }) => {
    const params = new URLSearchParams({ filter: next.filter ?? filter });
    if (next.page) params.set("page", String(next.page));
    if (next.id) params.set("id", next.id);
    return `${DASHBOARDS[viewer.role]}?${params}`;
  };

  return (
    <>
      <PortalBar
        viewer={viewer}
        title={title}
        page="dashboard"
        tabs={QUEUE_FILTERS.map((name) => ({
          href: href({ filter: name }),
          label: name === "pending" && pending > 0 ? `${FILTER_LABELS[name]} (${pending})` : FILTER_LABELS[name],
          active: name === filter,
        }))}
      />
      <div className="two">
        <div>
          {queue.length === 0 && <AccountCard viewer={viewer} />}
          {queueNote && queue.length > 0 && <p className="soft" style={{ marginBottom: 10 }}>{queueNote}</p>}
          {queue.map((row) => (
            <Link
              key={row.id}
              className={row.applicationId === selected ? "item on" : "item"}
              aria-current={row.applicationId === selected ? "true" : undefined}
              href={href({ page, id: row.applicationId })}
            >
              <span className="row sp">
                <b>{row.studentName}</b>
                <StatusTag status={row.status} />
              </span>
              <span className="soft">{row.rollNumber}</span>
            </Link>
          ))}
          <div className="row">
            {page > 0 && <ButtonLink href={href({ page: page - 1 })}>Previous</ButtonLink>}
            {rows.length > QUEUE_PAGE && <ButtonLink href={href({ page: page + 1 })}>Next</ButtonLink>}
          </div>
        </div>
        {review ? (
          <Review
            review={review}
            stage={stage}
            historyHref={(n) => `${href({ page, id: review.application.id })}&history=${n}`}
          />
        ) : id ? (
          <EmptyState title="Application not found">It is not with your office.</EmptyState>
        ) : filter === "pending" ? (
          <EmptyState title="Nothing waiting">{emptyText}</EmptyState>
        ) : (
          <EmptyState title="Nothing here">No applications have this status.</EmptyState>
        )}
      </div>
    </>
  );
}

function Review({
  review, stage, historyHref,
}: {
  review: NonNullable<Awaited<ReturnType<typeof getReview>>>;
  stage: Stage;
  historyHref: (page: number) => string;
}) {
  const { application, state, student, submission, request, waiting, files, history } = review;
  const { input, output, showsIdCard } = REVIEWS[stage];
  // Files come newest first.
  const received = files.find((file) => file.kind === input);
  const issued = submission.status === "APPROVED" ? files.find((file) => file.kind === output) : undefined;
  const shown = issued ?? received;
  // The one sent along with this submission. Academic Wing gets none attached and reads the newest.
  const idCard = showsIdCard
    ? files.find((file) => file.id === submission.idCardDocumentId) ?? files.find((file) => file.kind === "STUDENT_ID")
    : undefined;
  const papers = [shown, idCard].filter((file) => file !== undefined);
  // What a hospital decided is between the student and that hospital.
  const status = state.currentStage !== "HOSPITAL" ? state.stages[state.currentStage].status
    : stage === "HOSPITAL" ? submission.status : null;
  const completed = application.status === "COMPLETED" && (stage !== "HOSPITAL" || submission.status === "APPROVED");

  return (
    <div className="stack">
      {request && <RequestDetails request={request} preview />}
      <div className={papers.length > 1 ? "papers" : undefined}>
        {papers.map((file) => (
          <section key={file.id} aria-label={DOCUMENT_LABELS[file.kind]}>
            <h3>{DOCUMENT_LABELS[file.kind]}</h3>
            <FilePreview url={`/api/documents/${file.id}`} mimeType={file.mimeType} name={file.originalName} tall />
          </section>
        ))}
      </div>
      {waiting && (
        <DecisionCard
          key={submission.id}
          submissionId={submission.id}
          stage={stage}
          student={student}
          source={received ? { id: received.id, name: received.originalName, mimeType: received.mimeType } : null}
          form={officeForm(stage, { campus: student.campus, hospital: request?.hospital.name })}
          tests={request?.tests.map(({ name }) => name) ?? []}
          idCard={idCard ? { id: idCard.id, name: idCard.originalName } : null}
        />
      )}
      <Card>
        <div className="row sp" style={{ marginBottom: 14 }}>
          <h3>
            {completed
              ? "Completed"
              : waiting || stage === "HOSPITAL" ? "Student details" : `Now at ${STAGE_LABELS[state.currentStage]}`}
          </h3>
          {status && <StatusTag status={status} />}
        </div>
        <StudentDetails student={student}>
          <div className="sum">
            <span className="soft">Received</span>
            <b>{formatDate(submission.submittedAt ?? submission.createdAt)}</b>
          </div>
          {submission.attempt > 1 && (
            <div className="sum"><span className="soft">Attempt</span><Tag>{submission.attempt}</Tag></div>
          )}
        </StudentDetails>
      </Card>
      <DocumentList files={files} />
      <HistoryTable events={history} page={review.historyPage} pages={review.historyPages} href={historyHref} />
    </div>
  );
}

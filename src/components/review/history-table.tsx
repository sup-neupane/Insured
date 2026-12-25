import { Pager } from "@/components/pager";
import { DOCUMENT_LABELS, ROLE_LABELS, STAGE_LABELS } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import type { HistoryEvent } from "@/server/history";

export function describe({ type, stage, returnedTo }: Pick<HistoryEvent, "type" | "stage" | "returnedTo">): string {
  const office = STAGE_LABELS[stage];
  switch (type) {
    case "CREATED":
      return "Application started";
    case "UPLOADED":
      return "File uploaded";
    case "SUBMITTED":
      return `Submitted to ${office}`;
    case "APPROVED":
      return `Approved by ${office}`;
    case "REJECTED":
      return `Rejected by ${office}`;
    case "RETURNED":
      return returnedTo === "ACADEMIC_WING"
        ? `Returned to Academic Wing by ${office}`
        : `Revision requested by ${office}`;
    case "DOWNLOADED":
      return "File downloaded";
  }
}

/** Two columns only, so nothing is hidden on a narrow screen. Times are in Asia/Kathmandu. */
export function HistoryTable({
  events, page, pages, href,
}: {
  events: HistoryEvent[];
  page: number;
  pages: number;
  href: (page: number) => string;
}) {
  return (
    <section>
      <h3 style={{ marginBottom: 10 }}>History</h3>
      {events.length === 0 ? (
        <p className="soft">Nothing has happened yet.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Update</th><th>Comment</th></tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>
                  <b>{describe(event)}</b>
                  {event.documentKind && <div>{DOCUMENT_LABELS[event.documentKind]}</div>}
                  <div className="soft">{event.actorName}, {ROLE_LABELS[event.actorRole]}</div>
                  <div className="soft">{formatDate(event.createdAt)}</div>
                </td>
                <td className="wrapped">{event.comment}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager
        previous={page > 0 ? href(page - 1) : null}
        next={page + 1 < pages ? href(page + 1) : null}
      />
    </section>
  );
}

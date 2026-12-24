import { STAGE_LABELS } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import type { HistoryEvent } from "@/server/workflow";

export function describe({ type, stage, returnedTo }: HistoryEvent): string {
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

export function HistoryTable({ events }: { events: HistoryEvent[] }) {
  return (
    <section>
      <h3 style={{ marginBottom: 10 }}>History</h3>
      <table>
        <thead>
          <tr><th>Update</th><th>Comment</th><th>Date</th></tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.id}>
              <td><b>{describe(event)}</b></td>
              <td style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{event.comment}</td>
              <td className="soft">{formatDate(event.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

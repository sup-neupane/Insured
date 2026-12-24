import { STATUS_LABELS } from "@/lib/domain";
import type { Viewer } from "@/server/authorization";
import { getQueue } from "@/server/queries";
import { AccountCard } from "./account-card";
import { EmptyState } from "./empty-state";
import { PortalBar } from "./portal-bar";
import { Tag } from "./tag";

/** The dashboard shell shared by the five office roles. */
export async function OfficeDashboard({
  viewer,
  title,
  emptyText,
}: {
  viewer: Viewer;
  title: string;
  emptyText: string;
}) {
  const queue = await getQueue(viewer);
  return (
    <>
      <PortalBar viewer={viewer} title={title} page="dashboard" />
      <div className="two">
        <AccountCard viewer={viewer} />
        {queue.length === 0 ? (
          <EmptyState title="Nothing waiting">{emptyText}</EmptyState>
        ) : (
          <div>
            {queue.map((submission) => (
              <div className="item" key={submission.id}>
                <span className="row sp">
                  <b>{submission.studentName}</b>
                  <Tag>{STATUS_LABELS[submission.status]}</Tag>
                </span>
                <span className="soft">{submission.rollNumber}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

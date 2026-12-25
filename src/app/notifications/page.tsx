import type { Metadata } from "next";
import { z } from "zod";
import { EmptyState } from "@/components/empty-state";
import { Pager } from "@/components/pager";
import { PortalBar } from "@/components/portal-bar";
import { SubmitButton } from "@/components/submit-button";
import { Tag } from "@/components/tag";
import { formatDate } from "@/lib/format";
import { requirePage } from "@/server/authorization";
import { getNotifications, NOTIFICATION_PAGE } from "@/server/queries";
import { markAllRead, openNotification } from "./actions";

export const metadata: Metadata = { title: "Notifications" };

const pageSchema = z.coerce.number().int().min(0).max(10_000).catch(0);

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const viewer = await requirePage("/notifications");
  const page = pageSchema.parse((await searchParams).page);
  const rows = await getNotifications(viewer.id, page);
  const shown = rows.slice(0, NOTIFICATION_PAGE);
  return (
    <>
      <PortalBar viewer={viewer} title="Notifications" page="notifications" />
      {shown.some(({ readAt }) => !readAt) && (
        <form action={markAllRead} style={{ marginBottom: 14 }}>
          <SubmitButton pendingLabel="Marking">Mark all as read</SubmitButton>
        </form>
      )}
      {shown.length === 0 ? (
        <EmptyState title="No notifications">Updates about applications show up here.</EmptyState>
      ) : (
        shown.map(({ id, message, readAt, createdAt }) => (
          <form action={openNotification} key={id}>
            <input type="hidden" name="id" value={id} />
            <button className="item">
              <span className="row sp">
                <b>{message}</b>
                {!readAt && <Tag>New</Tag>}
              </span>
              <span className="soft">{formatDate(createdAt)}</span>
            </button>
          </form>
        ))
      )}
      <Pager
        previous={page > 0 ? `/notifications?page=${page - 1}` : null}
        next={rows.length > NOTIFICATION_PAGE ? `/notifications?page=${page + 1}` : null}
      />
    </>
  );
}

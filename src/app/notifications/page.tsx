import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { PortalBar } from "@/components/portal-bar";
import { Tag } from "@/components/tag";
import { formatDate } from "@/lib/format";
import { DASHBOARDS, requirePage } from "@/server/authorization";
import { getNotifications } from "@/server/queries";
import { markAllRead } from "./actions";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const viewer = await requirePage("/notifications");
  const notifications = await getNotifications(viewer.id);
  const dashboard = DASHBOARDS[viewer.role];
  return (
    <>
      <PortalBar viewer={viewer} title="Notifications" page="notifications" />
      {notifications.some(({ readAt }) => !readAt) && (
        <form action={markAllRead} style={{ marginBottom: 14 }}>
          <Button>Mark all as read</Button>
        </form>
      )}
      {notifications.length === 0 ? (
        <EmptyState title="No notifications">Updates about applications show up here.</EmptyState>
      ) : (
        notifications.map(({ id, applicationId, message, readAt, createdAt }) => (
          <Link
            className="item"
            key={id}
            prefetch={false}
            href={viewer.role === "STUDENT" || !applicationId ? dashboard : `${dashboard}?id=${applicationId}`}
          >
            <span className="row sp">
              <b>{message}</b>
              {!readAt && <Tag>New</Tag>}
            </span>
            <span className="soft">{formatDate(createdAt)}</span>
          </Link>
        ))
      )}
    </>
  );
}

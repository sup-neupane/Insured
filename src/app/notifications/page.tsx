import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PortalBar } from "@/components/portal-bar";
import { Tag } from "@/components/tag";
import { requirePage } from "@/server/authorization";
import { getNotifications } from "@/server/queries";

export const metadata: Metadata = { title: "Notifications" };

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kathmandu",
});

export default async function NotificationsPage() {
  const viewer = await requirePage("/notifications");
  const notifications = await getNotifications(viewer.id);
  return (
    <>
      <PortalBar viewer={viewer} title="Notifications" page="notifications" />
      {notifications.length === 0 ? (
        <EmptyState title="No notifications">Updates about applications show up here.</EmptyState>
      ) : (
        notifications.map(({ id, message, readAt, createdAt }) => (
          <div className="item" key={id}>
            <span className="row sp">
              <b>{message}</b>
              {!readAt && <Tag>New</Tag>}
            </span>
            <span className="soft">{dateFormat.format(createdAt)}</span>
          </div>
        ))
      )}
    </>
  );
}

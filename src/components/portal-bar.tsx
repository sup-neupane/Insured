import { logout } from "@/app/actions";
import { DASHBOARDS, type Viewer } from "@/server/authorization";
import { countUnreadNotifications } from "@/server/queries";
import { SubNav } from "./sub-nav";

/** The sub-heading row of every logged-in page, with notifications and logout. */
export async function PortalBar({
  viewer,
  title,
  page,
}: {
  viewer: Viewer;
  title: string;
  page: "dashboard" | "notifications";
}) {
  const unread = await countUnreadNotifications(viewer.id);
  return (
    <SubNav
      title={title}
      links={[
        {
          href: DASHBOARDS[viewer.role],
          label: viewer.role === "STUDENT" ? "My application" : "Queue",
          active: page === "dashboard",
        },
        {
          href: "/notifications",
          label: unread > 0 ? `Notifications (${unread})` : "Notifications",
          active: page === "notifications",
        },
      ]}
    >
      <form action={logout}>
        <button>Log out</button>
      </form>
    </SubNav>
  );
}

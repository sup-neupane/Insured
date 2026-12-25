import { logout } from "@/app/actions";
import { DASHBOARDS, type Viewer } from "@/server/authorization";
import { countUnreadNotifications } from "@/server/queries";
import { SubNav, type SubNavLink } from "./sub-nav";
import { UnreadLabel } from "./unread-label";

/** The sub-heading row of every logged-in page, with notifications and logout. */
export async function PortalBar({
  viewer,
  title,
  page,
  tabs,
}: {
  viewer: Viewer;
  title: string;
  page: "dashboard" | "notifications";
  /** Replaces the single link to the dashboard. */
  tabs?: SubNavLink[];
}) {
  const unread = await countUnreadNotifications(viewer.id);
  return (
    <SubNav
      title={title}
      links={[
        ...(tabs ?? [
          {
            href: DASHBOARDS[viewer.role],
            label: viewer.role === "STUDENT" ? "My application" : "Queue",
            active: page === "dashboard",
          },
        ]),
        {
          href: "/notifications",
          label: <UnreadLabel key={unread} initial={unread} />,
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

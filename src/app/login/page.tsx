import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SubNav } from "@/components/sub-nav";
import { DASHBOARDS, getViewer } from "@/server/authorization";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const viewer = await getViewer();
  if (viewer) redirect(viewer.mustChangePassword ? "/change-password" : DASHBOARDS[viewer.role]);

  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const staffPage = next?.startsWith("/admin") || next?.startsWith("/hospital");
  const kind = params.as === "staff" || (params.as !== "student" && staffPage) ? "staff" : "student";

  const href = (as: string) => `/login?${new URLSearchParams({ as, ...(next && { next }) })}`;
  return (
    <div className="narrow">
      <SubNav
        title="Log in"
        links={[
          { href: href("student"), label: "Student", active: kind === "student" },
          { href: href("staff"), label: "Staff", active: kind === "staff" },
        ]}
      />
      <LoginForm key={kind} kind={kind} next={next} />
    </div>
  );
}

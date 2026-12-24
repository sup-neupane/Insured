import type { Metadata } from "next";
import { logout } from "@/app/actions";
import { SubNav } from "@/components/sub-nav";
import { MIN_PASSWORD_LENGTH } from "@/server/auth/password";
import { requireLogin } from "@/server/authorization";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const viewer = await requireLogin();
  return (
    <div className="narrow">
      <SubNav title="Change password">
        <form action={logout}>
          <button>Log out</button>
        </form>
      </SubNav>
      {viewer.mustChangePassword && (
        <p className="soft" style={{ marginBottom: 16 }}>
          You are using a temporary password. Choose your own to continue.
        </p>
      )}
      <ChangePasswordForm minLength={MIN_PASSWORD_LENGTH} />
    </div>
  );
}

"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIp } from "@/server/auth/client-ip";
import { authenticate } from "@/server/auth/login";
import { endSession, startSession } from "@/server/auth/session-cookie";
import { pageAfterLogin } from "@/server/authorization";

export type LoginState = { error?: string; identifier?: string };

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

export async function login(_previous: LoginState, form: FormData): Promise<LoginState> {
  const kind = text(form, "kind");
  const identifier = text(form, "identifier");
  const ip = clientIp(
    (await headers()).get("x-forwarded-for"),
    Number(process.env.TRUSTED_PROXY_HOPS ?? 0),
  );

  const result = await authenticate({ kind, identifier, password: text(form, "password") }, ip);
  if (!result.ok) {
    if (result.reason === "RATE_LIMITED") {
      return { identifier, error: "Too many attempts. Try again in 15 minutes." };
    }
    const name = kind === "staff" ? "username" : "roll number";
    return { identifier, error: `Wrong ${name} or password.` };
  }

  await endSession();
  await startSession(result.user.id);
  redirect(
    result.user.mustChangePassword
      ? "/change-password"
      : pageAfterLogin(result.user.role, text(form, "next")),
  );
}

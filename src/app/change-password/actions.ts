"use server";

import { redirect } from "next/navigation";
import { changePassword, type PasswordField } from "@/server/auth/change-password";
import { startSession } from "@/server/auth/session-cookie";
import { DASHBOARDS, requireLogin } from "@/server/authorization";

export type ChangePasswordState = { field?: PasswordField; message?: string };

const text = (form: FormData, name: PasswordField) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

export async function submitNewPassword(
  _previous: ChangePasswordState,
  form: FormData,
): Promise<ChangePasswordState> {
  const viewer = await requireLogin();
  const result = await changePassword(viewer.id, {
    current: text(form, "current"),
    next: text(form, "next"),
    confirm: text(form, "confirm"),
  });
  if (!result.ok) return { field: result.field, message: result.message };

  await startSession(viewer.id);
  redirect(`${DASHBOARDS[viewer.role]}?notice=password-changed`);
}

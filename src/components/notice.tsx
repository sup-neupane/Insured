"use client";

import { useSearchParams } from "next/navigation";
import { Toast } from "./toast";

const NOTICES: Record<string, string> = {
  "logged-out": "You are logged out.",
  "password-changed": "Your password is changed.",
};

/** Shows a fixed message named by ?notice=, so a link cannot put its own text on the page. */
export function Notice() {
  const notice = useSearchParams().get("notice");
  const message = notice && Object.hasOwn(NOTICES, notice) ? NOTICES[notice] : undefined;
  return message ? <Toast key={notice} message={message} /> : null;
}

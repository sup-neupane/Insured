"use client";

import { useSearchParams } from "next/navigation";
import { Toast } from "./toast";

const NOTICES: Record<string, string> = {
  "logged-out": "You are logged out.",
  "password-changed": "Your password is changed.",
  approved: "Approved. The student is notified.",
  rejected: "Rejected. The student is notified.",
  returned: "Sent back. The student is notified.",
  "sent-to-tu": "Your letter is sent to TU.",
  requested: "Your request is sent to the hospital.",
  resubmitted: "Your application is submitted again.",
};

/** Shows a fixed message named by ?notice=, so a link cannot put its own text on the page. */
export function Notice() {
  const params = useSearchParams();
  const notice = params.get("notice");
  const message = notice && Object.hasOwn(NOTICES, notice) ? NOTICES[notice] : undefined;
  return message ? <Toast key={params.toString()} message={message} /> : null;
}

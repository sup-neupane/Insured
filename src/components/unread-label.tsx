"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const POLL_MS = 30_000;

/**
 * The text of the Notifications link. It polls while the tab is visible and reloads the server
 * data when the count changes, so progress follows what other offices do. Form input is kept.
 */
export function UnreadLabel({ initial }: { initial: number }) {
  const router = useRouter();
  const [unread, setUnread] = useState(initial);
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    if (ended) return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/notifications/unread", { cache: "no-store" });
        // Do not leave the page: the user may have unsaved work on it.
        if (response.status === 401) return setEnded(true);
        if (!response.ok) return;
        const { unread: next } = (await response.json()) as { unread: number };
        if (next !== unread) {
          setUnread(next);
          router.refresh();
        }
      } catch {
        // Offline: the next round tries again.
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [unread, ended, router]);

  if (ended) return "Notifications (log in again)";
  return unread > 0 ? `Notifications (${unread})` : "Notifications";
}
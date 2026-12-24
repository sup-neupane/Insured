import type { ReactNode } from "react";

export function Tag({ red = false, children }: { red?: boolean; children: ReactNode }) {
  return <span className={red ? "tag red" : "tag"}>{children}</span>;
}

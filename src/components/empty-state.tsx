import type { ReactNode } from "react";
import { Card } from "./card";

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h3>{title}</h3>
      <p className="soft">{children}</p>
    </Card>
  );
}

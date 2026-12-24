import { STATUS_LABELS, type Status } from "@/lib/domain";
import { Tag } from "./tag";

export function StatusTag({ status }: { status: Status }) {
  return <Tag red={status === "REJECTED" || status === "REVISION_REQUIRED"}>{STATUS_LABELS[status]}</Tag>;
}

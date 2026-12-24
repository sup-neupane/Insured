import { ROLE_LABELS } from "@/lib/domain";
import type { Viewer } from "@/server/authorization";
import { Card } from "./card";
import { Tag } from "./tag";

export function AccountCard({ viewer }: { viewer: Viewer }) {
  const details = [
    [viewer.role === "STUDENT" ? "Roll number" : "Username", viewer.loginName],
    ["Campus", viewer.campus],
    ["Hospital", viewer.hospitalName],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));

  return (
    <Card>
      <div className="row sp" style={{ marginBottom: 14 }}>
        <h3>{viewer.fullName}</h3>
        <Tag>{ROLE_LABELS[viewer.role]}</Tag>
      </div>
      {details.map(([label, value]) => (
        <div className="sum" key={label}>
          <span className="soft">{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </Card>
  );
}

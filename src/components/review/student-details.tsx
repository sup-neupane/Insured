import type { ReactNode } from "react";

export type StudentSummary = { fullName: string; rollNumber: string | null; campus: string | null };

/** Children are further `.sum` rows. */
export function StudentDetails({ student, children }: { student: StudentSummary; children?: ReactNode }) {
  const details = [
    ["Name", student.fullName],
    ["Roll number", student.rollNumber],
    ["Campus", student.campus],
  ];
  return (
    <div>
      {details.map(([label, value]) => (
        <div className="sum" key={label}>
          <span className="soft">{label}</span>
          <b>{value}</b>
        </div>
      ))}
      {children}
    </div>
  );
}

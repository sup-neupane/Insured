export const ROLES = [
  "STUDENT",
  "COLLEGE_ADMIN",
  "ACADEMIC_WING",
  "CAMPUS_CHIEF",
  "TU_ADMIN",
  "HOSPITAL",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  STUDENT: "Student",
  COLLEGE_ADMIN: "Campus Admin",
  ACADEMIC_WING: "Academic Wing",
  CAMPUS_CHIEF: "Campus Chief",
  TU_ADMIN: "TU Admin",
  HOSPITAL: "Hospital",
};

/** In the order an application passes through them. */
export const STAGES = ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF", "TU", "HOSPITAL"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  COLLEGE_ADMIN: "Campus Admin",
  ACADEMIC_WING: "Academic Wing",
  CAMPUS_CHIEF: "Campus Chief",
  TU: "TU",
  HOSPITAL: "Hospital",
};

/** The office role that decides each stage. */
export const STAGE_ROLE = {
  COLLEGE_ADMIN: "COLLEGE_ADMIN",
  ACADEMIC_WING: "ACADEMIC_WING",
  CAMPUS_CHIEF: "CAMPUS_CHIEF",
  TU: "TU_ADMIN",
  HOSPITAL: "HOSPITAL",
} as const satisfies Record<Stage, Role>;

export const STATUSES = [
  "LOCKED",
  "DRAFT",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "REVISION_REQUIRED",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  LOCKED: "Locked",
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  REVISION_REQUIRED: "Revision required",
};

export const APPLICATION_STATUSES = ["ACTIVE", "COMPLETED"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

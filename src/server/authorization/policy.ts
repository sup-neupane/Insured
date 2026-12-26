import {
  DOCUMENT_KINDS, STAGE_ROLE, STAGES, type DocumentKind, type Role, type Stage, type Status,
} from "@/lib/domain";

/** The pure half of the authorization module: no requests, no database. */

export const DASHBOARDS: Record<Role, string> = {
  STUDENT: "/student",
  COLLEGE_ADMIN: "/admin/campus",
  ACADEMIC_WING: "/admin/academic-wing",
  CAMPUS_CHIEF: "/admin/campus-chief",
  TU_ADMIN: "/admin/tu",
  HOSPITAL: "/hospital",
};

const ADMIN_ROLES: readonly Role[] = ["COLLEGE_ADMIN", "ACADEMIC_WING", "CAMPUS_CHIEF", "TU_ADMIN"];
const EVERYONE = Object.keys(DASHBOARDS) as Role[];

/** Every page that needs a login, and the roles that may open it. */
export const PAGE_ROLES = {
  "/student": ["STUDENT"],
  "/admin": ADMIN_ROLES,
  "/admin/campus": ["COLLEGE_ADMIN"],
  "/admin/academic-wing": ["ACADEMIC_WING"],
  "/admin/campus-chief": ["CAMPUS_CHIEF"],
  "/admin/tu": ["TU_ADMIN"],
  "/hospital": ["HOSPITAL"],
  "/notifications": EVERYONE,
} as const satisfies Record<string, readonly Role[]>;
export type ProtectedPage = keyof typeof PAGE_ROLES;

export function canOpenPage(role: Role, page: ProtectedPage): boolean {
  return (PAGE_ROLES[page] as readonly Role[]).includes(role);
}

/** Where to go after login: the requested page if it is one of ours and allowed. */
export function pageAfterLogin(role: Role, requested: string | null | undefined): string {
  if (requested && Object.hasOwn(PAGE_ROLES, requested)) {
    const page = requested as ProtectedPage;
    if (canOpenPage(role, page)) return page;
  }
  return DASHBOARDS[role];
}

export type Actor = {
  id: string;
  role: Role;
  campus: string | null;
  hospitalId: string | null;
};

export type ApplicationFacts = {
  studentId: string;
  campus: string;
  currentStage: Stage;
  /** Oldest attempt first. */
  submissions: readonly {
    id: string;
    stage: Stage;
    status: Status;
    hospitalId: string | null;
    /** Ids of the earlier files sent along with it: the approved original, the ID card and doctor's slips. */
    attachments: readonly string[];
  }[];
};

/** The stage an office role decides; null for students. */
export function stageOf(role: Role): Stage | null {
  return STAGES.find((stage) => STAGE_ROLE[stage] === role) ?? null;
}

/** The submissions that reached the actor's office; for a hospital, only those sent to it. */
function received(actor: Actor, application: ApplicationFacts) {
  const stage = stageOf(actor.role);
  return application.submissions.filter((submission) =>
    submission.stage === stage && submission.status !== "DRAFT"
    && (actor.role !== "HOSPITAL"
      || (actor.hospitalId !== null && submission.hospitalId === actor.hospitalId)));
}

/** The newest submission the actor's office received, if any. */
export function latestReceived(actor: Actor, application: ApplicationFacts) {
  return received(actor, application).at(-1);
}

/**
 * Students see their own applications. Offices see an application once it has been
 * submitted to their stage, limited to their campus or hospital.
 */
export function canViewApplication(actor: Actor, application: ApplicationFacts): boolean {
  if (actor.role === "STUDENT") return application.studentId === actor.id;

  const reached = received(actor, application).length > 0;
  switch (actor.role) {
    case "COLLEGE_ADMIN":
    case "ACADEMIC_WING":
    case "CAMPUS_CHIEF":
      return reached && actor.campus !== null && actor.campus === application.campus;
    case "TU_ADMIN":
    case "HOSPITAL":
      return reached;
  }
}

/**
 * The files each role works with: what it receives and what it produces. The unsigned
 * campus letter is missing from the student's list on purpose.
 */
const READABLE_KINDS: Record<Role, readonly DocumentKind[]> = {
  STUDENT: DOCUMENT_KINDS.filter((kind) => kind !== "CAMPUS_LETTER"),
  COLLEGE_ADMIN: ["FSU_LETTER", "STUDENT_ID", "STAMPED_FSU_LETTER"],
  ACADEMIC_WING: ["STAMPED_FSU_LETTER", "STUDENT_ID", "CAMPUS_LETTER"],
  CAMPUS_CHIEF: ["CAMPUS_LETTER", "STUDENT_ID", "SIGNED_CAMPUS_LETTER"],
  TU_ADMIN: ["SIGNED_CAMPUS_LETTER", "STUDENT_ID", "TU_LETTER"],
  HOSPITAL: ["TU_LETTER", "DOCTOR_SLIP", "APPROVAL_SLIP"],
};

/** TU and hospitals read only what was sent to them, or what they produced themselves. */
export function canReadDocument(
  actor: Actor,
  application: ApplicationFacts,
  document: { id: string; kind: DocumentKind; submissionId: string | null },
): boolean {
  if (!READABLE_KINDS[actor.role].includes(document.kind) || !canViewApplication(actor, application)) return false;
  if (actor.role !== "TU_ADMIN" && actor.role !== "HOSPITAL") return true;
  return received(actor, application).some(
    ({ id, attachments }) => id === document.submissionId || attachments.includes(document.id),
  );
}

/** The stages at or before the actor's own; null when the role is not limited by stage. */
export function readableStages(role: Role): Stage[] | null {
  const own = stageOf(role);
  return own ? STAGES.slice(0, STAGES.indexOf(own) + 1) : null;
}

/** For a hospital: the requests sent to it. */
export function receivedIds(actor: Actor, application: ApplicationFacts): string[] {
  return received(actor, application).map(({ id }) => id);
}

/**
 * Within an application the actor may view: offices read history up to their own stage,
 * plus later returns that came back to it or to an earlier stage. A hospital reads only
 * the history of requests sent to it.
 */
export function canReadEvent(
  actor: Actor,
  application: ApplicationFacts,
  event: { submissionId: string | null; stage: Stage; returnedTo: Stage | null },
): boolean {
  if (actor.role === "HOSPITAL")
    return received(actor, application).some(({ id }) => id === event.submissionId);
  const own = stageOf(actor.role);
  if (!own) return true;
  const reaches = (stage: Stage) => STAGES.indexOf(stage) <= STAGES.indexOf(own);
  return reaches(event.stage) || (event.returnedTo !== null && reaches(event.returnedTo));
}

/**
 * Whether the actor is the office the application is with now. The state machine then
 * decides whether the action itself is allowed.
 */
export function canDecide(actor: Actor, application: ApplicationFacts): boolean {
  if (stageOf(actor.role) !== application.currentStage) return false;
  if (actor.role !== "HOSPITAL") return canViewApplication(actor, application);

  // Only the hospital holding the latest request, not one that handled an earlier attempt.
  const latest = application.submissions.findLast((submission) => submission.stage === "HOSPITAL");
  return latest?.hospitalId === actor.hospitalId && canViewApplication(actor, application);
}

export function canSubmit(actor: Actor, application: ApplicationFacts): boolean {
  return actor.role === "STUDENT" && application.studentId === actor.id;
}

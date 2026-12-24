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
  submissions: readonly { stage: Stage; status: Status; hospitalId: string | null }[];
};

/** The stage an office role decides; null for students. */
export function stageOf(role: Role): Stage | null {
  return STAGES.find((stage) => STAGE_ROLE[stage] === role) ?? null;
}

/**
 * Students see their own applications. Offices see an application once it has been
 * submitted to their stage, limited to their campus or hospital.
 */
export function canViewApplication(actor: Actor, application: ApplicationFacts): boolean {
  if (actor.role === "STUDENT") return application.studentId === actor.id;

  const stage = stageOf(actor.role);
  const received = application.submissions.filter(
    (submission) => submission.stage === stage && submission.status !== "DRAFT",
  );
  switch (actor.role) {
    case "COLLEGE_ADMIN":
    case "ACADEMIC_WING":
    case "CAMPUS_CHIEF":
      return received.length > 0 && actor.campus !== null && actor.campus === application.campus;
    case "TU_ADMIN":
      return received.length > 0;
    case "HOSPITAL":
      return (
        actor.hospitalId !== null &&
        received.some((submission) => submission.hospitalId === actor.hospitalId)
      );
  }
}

/**
 * The files each role works with: what it receives and what it produces. The unsigned
 * campus letter is missing from the student's list on purpose.
 */
const READABLE_KINDS: Record<Role, readonly DocumentKind[]> = {
  STUDENT: DOCUMENT_KINDS.filter((kind) => kind !== "CAMPUS_LETTER"),
  COLLEGE_ADMIN: ["FSU_LETTER", "STUDENT_ID", "STAMPED_FSU_LETTER"],
  ACADEMIC_WING: ["STAMPED_FSU_LETTER", "CAMPUS_LETTER"],
  CAMPUS_CHIEF: ["CAMPUS_LETTER", "SIGNED_CAMPUS_LETTER"],
  TU_ADMIN: ["SIGNED_CAMPUS_LETTER", "TU_LETTER"],
  HOSPITAL: ["TU_LETTER", "DOCTOR_SLIP", "APPROVAL_SLIP"],
};

export function canReadDocument(actor: Actor, application: ApplicationFacts, kind: DocumentKind): boolean {
  return READABLE_KINDS[actor.role].includes(kind) && canViewApplication(actor, application);
}

/**
 * Within an application the actor may view: offices read history up to their own stage,
 * plus later returns that came back to it or to an earlier stage.
 */
export function canReadEvent(actor: Actor, event: { stage: Stage; returnedTo: Stage | null }): boolean {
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

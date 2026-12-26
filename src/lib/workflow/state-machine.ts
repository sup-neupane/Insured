import {
  STAGE_ROLE,
  STAGES,
  type ApplicationStatus,
  type Role,
  type Stage,
  type Status,
} from "@/lib/domain";

/** `attempt` is the highest attempt number ever used at the stage, 0 if none. */
export type StageState = { status: Status; attempt: number };

export type WorkflowState = {
  status: ApplicationStatus;
  currentStage: Stage;
  stages: Record<Stage, StageState>;
};

export type ReturnTarget = "STUDENT" | "ACADEMIC_WING";

export type Action =
  | { type: "SUBMIT" }
  | { type: "APPROVE" }
  | { type: "REJECT" }
  | { type: "RETURN"; to: ReturnTarget };

/** A write to `stage_submissions`. Apply every change, in order, in one transaction. */
export type RowChange =
  | { type: "open"; stage: Stage; attempt: number; status: Status }
  | { type: "update"; stage: Stage; attempt: number; status: Status }
  | { type: "invalidate"; stage: Stage; attempt: number };

export type Refusal =
  | "APPLICATION_COMPLETED"
  | "WRONG_ROLE"
  | "INVALID_STATUS"
  | "INVALID_RETURN_TARGET";

export type TransitionResult =
  | { ok: true; state: WorkflowState; changes: RowChange[] }
  | { ok: false; reason: Refusal };

/** Where each office may send an application back to. */
export const RETURN_TARGETS: Record<Stage, readonly ReturnTarget[]> = {
  COLLEGE_ADMIN: ["STUDENT"],
  ACADEMIC_WING: ["STUDENT"],
  CAMPUS_CHIEF: ["STUDENT", "ACADEMIC_WING"],
  TU: ["STUDENT", "ACADEMIC_WING"],
  HOSPITAL: ["STUDENT"],
};

/** The status a stage opens with when the one before it is approved. */
const STATUS_ON_ENTRY: Record<Stage, Status> = {
  COLLEGE_ADMIN: "DRAFT",
  ACADEMIC_WING: "SUBMITTED",
  CAMPUS_CHIEF: "SUBMITTED",
  TU: "SUBMITTED",
  HOSPITAL: "DRAFT",
};

/**
 * Where a draft or a revision belongs to the student. TU opens as SUBMITTED, but its revisions
 * go to the student, and applications from before automatic forwarding are still drafts there.
 */
const STUDENT_STAGES: readonly Stage[] = ["COLLEGE_ADMIN", "TU", "HOSPITAL"];

const LOCKED: StageState = { status: "LOCKED", attempt: 0 };

/** A new application: the first stage is a draft, everything after it is locked. */
export function startApplication(): { state: WorkflowState; changes: RowChange[] } {
  const draft = new Draft({
    status: "ACTIVE",
    currentStage: "COLLEGE_ADMIN",
    stages: {
      COLLEGE_ADMIN: LOCKED,
      ACADEMIC_WING: LOCKED,
      CAMPUS_CHIEF: LOCKED,
      TU: LOCKED,
      HOSPITAL: LOCKED,
    },
  });
  draft.open("COLLEGE_ADMIN", "DRAFT");
  return { state: draft.state, changes: draft.changes };
}

/** The only place a status is decided. Pure: it never changes `current`. */
export function transition(current: WorkflowState, actor: Role, action: Action): TransitionResult {
  if (current.status === "COMPLETED") return refuse("APPLICATION_COMPLETED");

  const stage = current.currentStage;
  const { status } = current.stages[stage];
  const draft = new Draft(current);

  if (action.type === "SUBMIT") {
    if (actor !== "STUDENT") return refuse("WRONG_ROLE");
    if (!studentMaySubmit(stage, status)) return refuse("INVALID_STATUS");
    if (status === "DRAFT") draft.update(stage, "SUBMITTED");
    else draft.open(stage, "SUBMITTED");
    return draft.done();
  }

  if (actor !== STAGE_ROLE[stage]) return refuse("WRONG_ROLE");
  if (!officeMayDecide(stage, status)) return refuse("INVALID_STATUS");

  switch (action.type) {
    case "APPROVE": {
      if (status === "SUBMITTED") draft.update(stage, "APPROVED");
      else draft.open(stage, "APPROVED");

      const next = STAGES[STAGES.indexOf(stage) + 1];
      if (next) {
        draft.open(next, STATUS_ON_ENTRY[next]);
        draft.state.currentStage = next;
      } else {
        draft.state.status = "COMPLETED";
      }
      return draft.done();
    }

    case "REJECT":
      draft.update(stage, "REJECTED");
      return draft.done();

    case "RETURN": {
      if (!RETURN_TARGETS[stage].includes(action.to)) return refuse("INVALID_RETURN_TARGET");

      const target = returnStage(stage, action.to);
      draft.update(stage, "REVISION_REQUIRED");
      if (target !== stage) {
        draft.update(target, "REVISION_REQUIRED");
        for (const later of STAGES.slice(STAGES.indexOf(target) + 1)) draft.invalidate(later);
        draft.state.currentStage = target;
      }
      return draft.done();
    }
  }
}

/** Whether the stage is waiting for its office. */
export function officeMayDecide(stage: Stage, status: Status): boolean {
  return status === "SUBMITTED" || (stage === "ACADEMIC_WING" && status === "REVISION_REQUIRED");
}

/** A letter returned to Academic Wing is corrected by that office, not by the student. */
export function studentMaySubmit(stage: Stage, status: Status): boolean {
  if (status === "REJECTED") return true;
  return STUDENT_STAGES.includes(stage) && (status === "DRAFT" || status === "REVISION_REQUIRED");
}

function returnStage(from: Stage, to: ReturnTarget): Stage {
  if (to === "ACADEMIC_WING") return "ACADEMIC_WING";
  return from === "TU" || from === "HOSPITAL" ? from : "COLLEGE_ADMIN";
}

/** Rebuilds the state from an application and its `stage_submissions` rows. */
export function readState(
  application: { status: ApplicationStatus; currentStage: Stage },
  rows: readonly { stage: Stage; attempt: number; status: Status; invalidatedAt: Date | null }[],
): WorkflowState {
  const stageState = (stage: Stage): StageState => {
    const latest = rows
      .filter((row) => row.stage === stage)
      .reduce<(typeof rows)[number] | null>(
        (best, row) => (best && best.attempt > row.attempt ? best : row),
        null,
      );
    if (!latest) return LOCKED;
    return { status: latest.invalidatedAt ? "LOCKED" : latest.status, attempt: latest.attempt };
  };
  return {
    status: application.status,
    currentStage: application.currentStage,
    stages: {
      COLLEGE_ADMIN: stageState("COLLEGE_ADMIN"),
      ACADEMIC_WING: stageState("ACADEMIC_WING"),
      CAMPUS_CHIEF: stageState("CAMPUS_CHIEF"),
      TU: stageState("TU"),
      HOSPITAL: stageState("HOSPITAL"),
    },
  };
}

function refuse(reason: Refusal): TransitionResult {
  return { ok: false, reason };
}

/** Changes a copy of the state and records the matching row changes. */
class Draft {
  readonly state: WorkflowState;
  readonly changes: RowChange[] = [];

  constructor(from: WorkflowState) {
    this.state = { ...from, stages: { ...from.stages } };
  }

  open(stage: Stage, status: Status) {
    const attempt = this.state.stages[stage].attempt + 1;
    this.state.stages[stage] = { status, attempt };
    this.changes.push({ type: "open", stage, attempt, status });
  }

  update(stage: Stage, status: Status) {
    const { attempt, status: before } = this.state.stages[stage];
    if (before === status) return;
    this.state.stages[stage] = { status, attempt };
    this.changes.push({ type: "update", stage, attempt, status });
  }

  invalidate(stage: Stage) {
    const { attempt, status } = this.state.stages[stage];
    if (status === "LOCKED") return;
    this.state.stages[stage] = { status: "LOCKED", attempt };
    this.changes.push({ type: "invalidate", stage, attempt });
  }

  done(): TransitionResult {
    return { ok: true, state: this.state, changes: this.changes };
  }
}

import { describe, expect, test } from "bun:test";
import { ROLES, STAGES, type Role, type Stage, type Status } from "@/lib/domain";
import {
  readState,
  startApplication,
  transition,
  type Action,
  type RowChange,
  type WorkflowState,
} from "@/lib/workflow/state-machine";

const ACTIONS = {
  submit: { type: "SUBMIT" },
  approve: { type: "APPROVE" },
  reject: { type: "REJECT" },
  returnToStudent: { type: "RETURN", to: "STUDENT" },
  returnToWing: { type: "RETURN", to: "ACADEMIC_WING" },
} as const satisfies Record<string, Action>;
type ActionName = keyof typeof ACTIONS;

const LIVE_STATUSES = ["LOCKED", "DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "REVISION_REQUIRED"] as const;

/** An application at `stage`: everything before it approved, everything after it locked. */
function at(stage: Stage, status: Status): WorkflowState {
  const position = STAGES.indexOf(stage);
  const stages = Object.fromEntries(
    STAGES.map((s, i) => [
      s,
      i < position
        ? { status: "APPROVED", attempt: 1 }
        : i === position
          ? { status, attempt: 1 }
          : { status: "LOCKED", attempt: 0 },
    ]),
  ) as WorkflowState["stages"];
  return { status: "ACTIVE", currentStage: stage, stages };
}

const summary = (state: WorkflowState) => ({
  status: state.status,
  current: state.currentStage,
  stages: STAGES.map((s) => `${state.stages[s].status} ${state.stages[s].attempt}`),
});

// Written by hand from the requirements: "stage status role action" -> "next stage, its status".
const ALLOWED: Record<string, string> = {
  "COLLEGE_ADMIN DRAFT STUDENT submit": "COLLEGE_ADMIN SUBMITTED",
  "COLLEGE_ADMIN REJECTED STUDENT submit": "COLLEGE_ADMIN SUBMITTED",
  "COLLEGE_ADMIN REVISION_REQUIRED STUDENT submit": "COLLEGE_ADMIN SUBMITTED",
  "COLLEGE_ADMIN SUBMITTED COLLEGE_ADMIN approve": "ACADEMIC_WING SUBMITTED",
  "COLLEGE_ADMIN SUBMITTED COLLEGE_ADMIN reject": "COLLEGE_ADMIN REJECTED",
  "COLLEGE_ADMIN SUBMITTED COLLEGE_ADMIN returnToStudent": "COLLEGE_ADMIN REVISION_REQUIRED",

  "ACADEMIC_WING REJECTED STUDENT submit": "ACADEMIC_WING SUBMITTED",
  "ACADEMIC_WING SUBMITTED ACADEMIC_WING approve": "CAMPUS_CHIEF SUBMITTED",
  "ACADEMIC_WING SUBMITTED ACADEMIC_WING reject": "ACADEMIC_WING REJECTED",
  "ACADEMIC_WING SUBMITTED ACADEMIC_WING returnToStudent": "COLLEGE_ADMIN REVISION_REQUIRED",
  "ACADEMIC_WING REVISION_REQUIRED ACADEMIC_WING approve": "CAMPUS_CHIEF SUBMITTED",
  "ACADEMIC_WING REVISION_REQUIRED ACADEMIC_WING reject": "ACADEMIC_WING REJECTED",
  "ACADEMIC_WING REVISION_REQUIRED ACADEMIC_WING returnToStudent": "COLLEGE_ADMIN REVISION_REQUIRED",

  "CAMPUS_CHIEF REJECTED STUDENT submit": "CAMPUS_CHIEF SUBMITTED",
  "CAMPUS_CHIEF SUBMITTED CAMPUS_CHIEF approve": "TU SUBMITTED",
  "CAMPUS_CHIEF SUBMITTED CAMPUS_CHIEF reject": "CAMPUS_CHIEF REJECTED",
  "CAMPUS_CHIEF SUBMITTED CAMPUS_CHIEF returnToStudent": "COLLEGE_ADMIN REVISION_REQUIRED",
  "CAMPUS_CHIEF SUBMITTED CAMPUS_CHIEF returnToWing": "ACADEMIC_WING REVISION_REQUIRED",

  // Only applications that reached TU before forwarding became automatic.
  "TU DRAFT STUDENT submit": "TU SUBMITTED",
  "TU REJECTED STUDENT submit": "TU SUBMITTED",
  "TU REVISION_REQUIRED STUDENT submit": "TU SUBMITTED",
  "TU SUBMITTED TU_ADMIN approve": "HOSPITAL DRAFT",
  "TU SUBMITTED TU_ADMIN reject": "TU REJECTED",
  "TU SUBMITTED TU_ADMIN returnToStudent": "TU REVISION_REQUIRED",
  "TU SUBMITTED TU_ADMIN returnToWing": "ACADEMIC_WING REVISION_REQUIRED",

  "HOSPITAL DRAFT STUDENT submit": "HOSPITAL SUBMITTED",
  "HOSPITAL REJECTED STUDENT submit": "HOSPITAL SUBMITTED",
  "HOSPITAL REVISION_REQUIRED STUDENT submit": "HOSPITAL SUBMITTED",
  "HOSPITAL SUBMITTED HOSPITAL approve": "HOSPITAL APPROVED",
  "HOSPITAL SUBMITTED HOSPITAL reject": "HOSPITAL REJECTED",
  "HOSPITAL SUBMITTED HOSPITAL returnToStudent": "HOSPITAL REVISION_REQUIRED",
};

describe("every stage, status, role and action", () => {
  const seen = new Set<string>();
  for (const stage of STAGES) {
    for (const status of LIVE_STATUSES) {
      for (const role of ROLES) {
        for (const action of Object.keys(ACTIONS) as ActionName[]) {
          const key = `${stage} ${status} ${role} ${action}`;
          const expected = ALLOWED[key];
          if (expected) seen.add(key);
          test(`${key}: ${expected ?? "refused"}`, () => {
            const before = at(stage, status);
            const copy = structuredClone(before);
            const result = transition(before, role, ACTIONS[action]);
            expect(before).toEqual(copy);
            expect(result.ok).toBe(expected !== undefined);
            if (result.ok) {
              const { currentStage, stages } = result.state;
              expect(`${currentStage} ${stages[currentStage].status}`).toBe(expected!);
            }
          });
        }
      }
    }
  }
  test("the table has no key the loop never reached", () => {
    expect(seen.size).toBe(Object.keys(ALLOWED).length);
  });
});

/** Plays actions from the start, saving row changes the way the database will. */
function play(steps: [Role, Action][]) {
  type Row = { stage: Stage; attempt: number; status: Status; invalidatedAt: Date | null };
  const rows: Row[] = [];
  const save = (changes: RowChange[]) => {
    for (const change of changes) {
      const row = rows.find((r) => r.stage === change.stage && r.attempt === change.attempt);
      if (change.type === "open") {
        expect(row).toBeUndefined();
        const { stage, attempt, status } = change;
        rows.push({ stage, attempt, status, invalidatedAt: null });
      } else if (change.type === "update") {
        row!.status = change.status;
      } else {
        row!.invalidatedAt = new Date();
      }
    }
  };
  const start = startApplication();
  save(start.changes);
  let state = start.state;
  for (const [role, action] of steps) {
    const result = transition(state, role, action);
    if (!result.ok) throw new Error(`${role} ${action.type} at ${state.currentStage}: ${result.reason}`);
    save(result.changes);
    state = result.state;
    // The saved rows alone must be enough to rebuild the state.
    expect(readState(state, rows)).toEqual(state);
  }
  return { state, rows };
}

const { submit, approve, reject, returnToStudent, returnToWing } = ACTIONS;
const toChief: [Role, Action][] = [
  ["STUDENT", submit],
  ["COLLEGE_ADMIN", approve],
  ["ACADEMIC_WING", approve],
];
const toTu: [Role, Action][] = [...toChief, ["CAMPUS_CHIEF", approve]];
const toHospital: [Role, Action][] = [...toTu, ["TU_ADMIN", approve], ["STUDENT", submit]];

describe("whole journeys", () => {
  test("a new application is a draft with everything else locked", () => {
    expect(summary(startApplication().state)).toEqual({
      status: "ACTIVE",
      current: "COLLEGE_ADMIN",
      stages: ["DRAFT 1", "LOCKED 0", "LOCKED 0", "LOCKED 0", "LOCKED 0"],
    });
  });

  test("approval at every stage completes the application, and nothing moves after that", () => {
    const { state } = play([...toHospital, ["HOSPITAL", approve]]);
    expect(summary(state)).toEqual({
      status: "COMPLETED",
      current: "HOSPITAL",
      stages: Array(5).fill("APPROVED 1"),
    });
    for (const role of ROLES) {
      for (const action of Object.values(ACTIONS)) {
        expect(transition(state, role, action)).toEqual({ ok: false, reason: "APPLICATION_COMPLETED" });
      }
    }
  });

  test("rejection allows a new attempt at the same stage", () => {
    const { state } = play([...toTu, ["TU_ADMIN", reject], ["STUDENT", submit]]);
    expect(summary(state).stages).toEqual([
      "APPROVED 1", "APPROVED 1", "APPROVED 1", "SUBMITTED 2", "LOCKED 0",
    ]);
  });

  test("Campus Chief to student restarts at Campus Admin and keeps old rows", () => {
    const { state, rows } = play([...toChief, ["CAMPUS_CHIEF", returnToStudent]]);
    expect(summary(state).stages).toEqual([
      "REVISION_REQUIRED 1", "LOCKED 1", "LOCKED 1", "LOCKED 0", "LOCKED 0",
    ]);
    expect(rows.map((r) => [r.stage, r.status, r.invalidatedAt !== null])).toEqual([
      ["COLLEGE_ADMIN", "REVISION_REQUIRED", false],
      ["ACADEMIC_WING", "APPROVED", true],
      ["CAMPUS_CHIEF", "REVISION_REQUIRED", true],
    ]);
  });

  test("TU to Academic Wing invalidates later approvals; the wing redoes its letter", () => {
    const returned = play([...toTu, ["TU_ADMIN", returnToWing]]);
    expect(summary(returned.state).stages).toEqual([
      "APPROVED 1", "REVISION_REQUIRED 1", "LOCKED 1", "LOCKED 1", "LOCKED 0",
    ]);
    const redone = play([
      ...toTu,
      ["TU_ADMIN", returnToWing],
      ["ACADEMIC_WING", approve],
      ["CAMPUS_CHIEF", approve],
    ]);
    expect(summary(redone.state).stages).toEqual([
      "APPROVED 1", "APPROVED 2", "APPROVED 2", "SUBMITTED 2", "LOCKED 0",
    ]);
  });

  test("the student replies to a TU revision, although TU opened as submitted", () => {
    expect(summary(play(toTu).state).stages[3]).toBe("SUBMITTED 1");
    const { state } = play([...toTu, ["TU_ADMIN", returnToStudent], ["STUDENT", submit], ["TU_ADMIN", approve]]);
    expect(summary(state).stages).toEqual([
      "APPROVED 1", "APPROVED 1", "APPROVED 1", "APPROVED 2", "DRAFT 1",
    ]);
  });

  test("TU and Hospital to student stay at their stage and keep earlier approvals", () => {
    const { state } = play([...toHospital, ["HOSPITAL", returnToStudent], ["STUDENT", submit]]);
    expect(summary(state).stages).toEqual([
      "APPROVED 1", "APPROVED 1", "APPROVED 1", "APPROVED 1", "SUBMITTED 2",
    ]);
  });

  test("a full restart after a return still completes", () => {
    const { state } = play([
      ...toChief,
      ["CAMPUS_CHIEF", returnToStudent],
      ...toHospital,
      ["HOSPITAL", approve],
    ]);
    expect(summary(state).stages).toEqual([
      "APPROVED 2", "APPROVED 2", "APPROVED 2", "APPROVED 1", "APPROVED 1",
    ]);
  });
});

import { describe, expect, test } from "bun:test";
import { STAGES, type Stage, type Status } from "@/lib/domain";
import { nextAction, stageNotes } from "@/lib/journey";
import type { WorkflowState } from "@/lib/workflow/state-machine";

function state(currentStage: Stage, status: Status): WorkflowState {
  const stages = Object.fromEntries(
    STAGES.map((stage) => [stage, { status: stage === currentStage ? status : "LOCKED", attempt: 1 }]),
  ) as WorkflowState["stages"];
  return { status: "ACTIVE", currentStage, stages };
}

describe("next action", () => {
  test.each([
    ["COLLEGE_ADMIN", "DRAFT", "Write your FSU letter"],
    ["COLLEGE_ADMIN", "REVISION_REQUIRED", "Correct your FSU letter"],
    ["COLLEGE_ADMIN", "SUBMITTED", "Wait for Campus Admin"],
    ["ACADEMIC_WING", "REJECTED", "Reply to Academic Wing"],
    ["ACADEMIC_WING", "REVISION_REQUIRED", "Wait for Academic Wing"],
    ["CAMPUS_CHIEF", "REJECTED", "Reply to Campus Chief"],
    ["TU", "DRAFT", "Submit your signed campus letter"],
    ["TU", "SUBMITTED", "Wait for TU"],
    ["TU", "REVISION_REQUIRED", "Reply to TU"],
    ["HOSPITAL", "DRAFT", "Request your medical tests"],
    ["HOSPITAL", "REJECTED", "Correct your medical tests"],
  ] as const)("%s %s", (stage, status, text) => {
    expect(nextAction(state(stage, status))).toContain(text);
  });
});

describe("stage notes", () => {
  const returned = { type: "RETURNED", stage: "TU", returnedTo: "ACADEMIC_WING", comment: "Wrong name" } as const;

  test("a return is shown at the stage that received it", () => {
    const { stages } = state("ACADEMIC_WING", "REVISION_REQUIRED");
    expect(stageNotes([returned], stages)).toEqual({ ACADEMIC_WING: returned });
  });

  test("a comment that no longer explains the status is not shown", () => {
    const { stages } = state("ACADEMIC_WING", "SUBMITTED");
    expect(stageNotes([returned], stages)).toEqual({});
  });
});
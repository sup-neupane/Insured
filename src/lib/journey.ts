import { STAGE_LABELS, type Stage, type Status } from "./domain";
import { studentMaySubmit, type WorkflowState } from "./workflow/state-machine";

/** What the student should do now, in one sentence. */
export function nextAction({ status: application, currentStage: stage, stages }: WorkflowState): string {
  if (application === "COMPLETED") return "Nothing left to do. Download your approval slip.";
  const { status } = stages[stage];
  if (!studentMaySubmit(stage, status)) return `Nothing to do. Wait for ${STAGE_LABELS[stage]}.`;
  if (stage === "COLLEGE_ADMIN")
    return status === "DRAFT"
      ? "Write your FSU letter, then upload it with your student ID card."
      : "Correct your FSU letter, then upload it again.";
  if (stage === "TU" && status === "DRAFT") return "Submit your signed campus letter to TU.";
  if (stage === "HOSPITAL")
    return status === "DRAFT"
      ? "Request your medical tests from a hospital."
      : "Correct your medical tests and send them again.";
  return `Reply to ${STAGE_LABELS[stage]} and submit again.`;
}

const RESULT = { APPROVED: "APPROVED", REJECTED: "REJECTED", RETURNED: "REVISION_REQUIRED" } as const;

type Decision = {
  type: string;
  stage: Stage;
  returnedTo: Stage | null;
  comment: string | null;
};

/**
 * The comment to show beside each stage: that of its newest decision, if it still explains the
 * stage's status. A return belongs to the stage that received it. `decisions` are newest first.
 */
export function stageNotes<T extends Decision>(
  decisions: readonly T[], stages: Record<Stage, { status: Status }>,
): Partial<Record<Stage, T>> {
  const seen = new Set<Stage>();
  const notes: Partial<Record<Stage, T>> = {};
  for (const decision of decisions) {
    const stage = decision.returnedTo ?? decision.stage;
    if (seen.has(stage)) continue;
    seen.add(stage);
    if (decision.comment && stages[stage].status === RESULT[decision.type as keyof typeof RESULT])
      notes[stage] = decision;
  }
  return notes;
}
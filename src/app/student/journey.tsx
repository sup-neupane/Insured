import { Card } from "@/components/card";
import { describe } from "@/components/review/history-table";
import { StatusTag } from "@/components/status-tag";
import { Tag } from "@/components/tag";
import { STAGE_LABELS, STAGES, STATUS_LABELS } from "@/lib/domain";
import { nextAction, stageNotes } from "@/lib/journey";
import type { WorkflowState } from "@/lib/workflow/state-machine";
import type { HistoryEvent } from "@/server/history";

/** The five stages. With no `state`, the application has not started. */
export function Journey({ state, decisions = [] }: { state: WorkflowState | null; decisions?: HistoryEvent[] }) {
  const status = (stage: (typeof STAGES)[number]) => state?.stages[stage].status ?? "LOCKED";
  const done = STAGES.filter((stage) => status(stage) === "APPROVED").length;
  const notes = state ? stageNotes(decisions, state.stages) : {};
  const active = state?.status === "ACTIVE" ? state : null;

  return (
    <Card>
      <div className="row sp">
        <h3>
          {!state ? "No application yet" : !active ? "Completed" : `With ${
            nextAction(active).startsWith("Nothing to do") ? STAGE_LABELS[active.currentStage] : "you"
          }`}
        </h3>
        {state && <StatusTag status={status(state.currentStage)} />}
      </div>
      <p style={{ marginTop: 8 }}>
        <span className="soft">Next: </span>
        {state ? nextAction(state) : "Write your FSU letter, then upload it with your student ID card."}
      </p>
      <p style={{ margin: "14px 0 8px" }}><b>{done} of {STAGES.length} stages done</b></p>
      <div
        className="bar" style={{ marginBottom: 18 }} role="progressbar" aria-label="Stages done"
        aria-valuenow={done} aria-valuemin={0} aria-valuemax={STAGES.length}
      >
        <i style={{ width: `${(done / STAGES.length) * 100}%` }} />
      </div>
      <ol className="steps">
        {STAGES.map((stage, i) => {
          const value = status(stage);
          const now = active?.currentStage === stage;
          const refused = value === "REJECTED" || value === "REVISION_REQUIRED";
          const note = notes[stage];
          const tone = value === "APPROVED" ? "ok" : refused ? "bad" : now ? "now" : undefined;
          return (
            <li key={stage} className={tone} aria-current={now ? "step" : undefined}>
              <span className="dot">{value === "APPROVED" ? "✓" : refused ? "!" : i + 1}</span>
              <span>
                <b>{STAGE_LABELS[stage]}</b>
                <small>{value === "SUBMITTED" ? "Pending" : STATUS_LABELS[value]}</small>
                {note && <small className="wrapped note">{describe(note)}: {note.comment}</small>}
              </span>
              {now && <Tag red={refused}>Current</Tag>}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
import type { Hearing } from "@/lib/recording/types";
import type { WorkspaceSubject } from "@/lib/workspace/tabs";

// DIAAT-556 (workspace-3), SD-20: the journey indicator is a list of the steps that apply to the
// hearing, each done or not, the first one not done being the step the judge is at.

export type JourneyStepId =
  | "details"
  | "record"
  | "notes"
  | "decision"
  | "issued";

export interface JourneyStep {
  id: JourneyStepId;
  label: string;
  done: boolean;
  /** The first step that is not done (`aria-current="step"`). */
  current: boolean;
}

export interface JourneyInput {
  subject: WorkspaceSubject;
  hearing: Hearing | null;
  /** `decision_tab` (D33): Decision and Issued steps exist only with it. */
  decisionTab: boolean;
  /**
   * The workspace has a dictation (Details and Notes steps apply). Default: the live draft has one,
   * a recording hearing has not; a hearing entity (workspace-26) has when the role may dictate.
   */
  dictation?: boolean;
  /** From the workspace extras (dictation): every required answer is given. */
  detailsDone?: boolean;
  /** From the workspace extras (dictation): any words dictated or typed. */
  hasDictatedWords?: boolean;
  /**
   * From the stored decision's state (`decision-14`): Decision is done when it is `ready` or
   * `issued`, Issued when it is `issued`. Both default to not done.
   */
  decisionDone?: boolean;
  issued?: boolean;
}

/**
 * The steps that apply, in order. In 2a a recording hearing has only "Record of hearing" (done
 * when every day is transcribed), and the live dictation draft has "Details" and "Notes" (their
 * state comes from the extras the dictation workspace supplies, so until it does they are not
 * done). "Decision" and "Issued" are added only when the Decision tab is on.
 */
export function journeySteps(input: JourneyInput): JourneyStep[] {
  const steps: Omit<JourneyStep, "current">[] = [];
  const dictation = input.dictation ?? input.subject === "current";
  if (dictation) {
    steps.push({
      id: "details",
      label: "Details",
      done: input.detailsDone === true,
    });
  }
  if (input.subject !== "current") {
    const days = input.hearing?.days ?? [];
    steps.push({
      id: "record",
      label: "Record of hearing",
      done: days.length > 0 && days.every((day) => day.status === "COMPLETED"),
    });
  }
  if (dictation) {
    steps.push({
      id: "notes",
      label: "Notes",
      done: input.hasDictatedWords === true,
    });
  }
  if (input.decisionTab && input.subject !== "current") {
    steps.push({
      id: "decision",
      label: "Decision",
      done: input.decisionDone === true,
    });
    steps.push({
      id: "issued",
      label: "Issued",
      done: input.issued === true,
    });
  }
  const at = steps.findIndex((step) => !step.done);
  return steps.map((step, index) => ({ ...step, current: index === at }));
}

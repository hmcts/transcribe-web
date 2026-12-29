import { describe, expect, it } from "vitest";
import type { JobStatus, TranscriptionJob } from "@/lib/recording/types";
import { journeySteps } from "@/lib/workspace/journey";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

// DIAAT-556 (workspace-3), SD-20: the steps that apply, done or not, and the one the judge is at.

function job(id: string, status: JobStatus): TranscriptionJob {
  return {
    id,
    caseReference: "PA/05217/2025",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.wav`,
    status,
    progressPercent: 0,
    uploadedAt: "2026-01-15T10:00:00Z",
  };
}
const recording = (...statuses: JobStatus[]) =>
  hearingOf(statuses.map((status, i) => job(`j${i}`, status)));

const summary = (steps: ReturnType<typeof journeySteps>) =>
  steps.map(
    (s) => `${s.id}:${s.done ? "done" : "todo"}${s.current ? "*" : ""}`
  );

describe("journeySteps", () => {
  it("gives a recording hearing only Record of hearing: Details and Notes are not shown in 2a", () => {
    const steps = journeySteps({
      subject: "recording",
      hearing: recording("COMPLETED"),
      decisionTab: false,
    });
    expect(steps.map((s) => s.label)).toEqual(["Record of hearing"]);
    expect(summary(steps)).toEqual(["record:done"]);
  });

  it("is not done while any day is still being transcribed or has failed", () => {
    for (const mix of [
      ["COMPLETED", "PROCESSING"],
      ["COMPLETED", "FAILED"],
      ["PENDING"],
    ] as JobStatus[][]) {
      const steps = journeySteps({
        subject: "recording",
        hearing: recording(...mix),
        decisionTab: false,
      });
      expect(summary(steps)).toEqual(["record:todo*"]);
    }
  });

  it("gives a hearing entity with a dictation Details, Record of hearing, then Notes (workspace-26)", () => {
    const steps = journeySteps({
      subject: "hearing",
      hearing: recording("COMPLETED"),
      decisionTab: false,
      dictation: true,
      detailsDone: true,
    });
    expect(summary(steps)).toEqual([
      "details:done",
      "record:done",
      "notes:todo*",
    ]);
    // With no dictation (a role or a switch that has none) it is the recording's one step.
    expect(
      summary(
        journeySteps({
          subject: "hearing",
          hearing: null,
          decisionTab: false,
          dictation: false,
        })
      )
    ).toEqual(["record:todo*"]);
  });

  it("gives the live dictation Details then Notes, from the extras", () => {
    const base = {
      subject: "current",
      hearing: null,
      decisionTab: false,
    } as const;
    expect(summary(journeySteps(base))).toEqual([
      "details:todo*",
      "notes:todo",
    ]);
    expect(summary(journeySteps({ ...base, detailsDone: true }))).toEqual([
      "details:done",
      "notes:todo*",
    ]);
    expect(
      summary(
        journeySteps({ ...base, detailsDone: true, hasDictatedWords: true })
      )
    ).toEqual(["details:done", "notes:done"]);
  });

  it("marks only the first step that is not done as current", () => {
    const steps = journeySteps({
      subject: "current",
      hearing: null,
      decisionTab: true,
      hasDictatedWords: true,
    });
    // No Decision or Issued step for the live draft, with the tab on: nothing can be stored there.
    expect(summary(steps)).toEqual(["details:todo*", "notes:done"]);
  });

  it("has no current step when every step is done", () => {
    const steps = journeySteps({
      subject: "recording",
      hearing: recording("COMPLETED"),
      decisionTab: false,
    });
    expect(steps.some((s) => s.current)).toBe(false);
  });

  it("adds Decision and Issued only with the decision tab", () => {
    const off = journeySteps({
      subject: "recording",
      hearing: recording("COMPLETED"),
      decisionTab: false,
    });
    const on = journeySteps({
      subject: "recording",
      hearing: recording("COMPLETED"),
      decisionTab: true,
    });
    expect(off.map((s) => s.id)).toEqual(["record"]);
    expect(on.map((s) => s.id)).toEqual(["record", "decision", "issued"]);
    expect(on.find((s) => s.id === "decision")?.current).toBe(true);
  });
});

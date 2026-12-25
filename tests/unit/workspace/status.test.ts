import { describe, expect, it } from "vitest";
import type { JobStatus, TranscriptionJob } from "@/lib/recording/types";
import { headerStatus } from "@/lib/workspace/status";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

// DIAAT-556 (workspace-3), D3: the header's word for a recording hearing, from its days.

function job(id: string, status: JobStatus): TranscriptionJob {
  return {
    id,
    caseReference: "PA/05217/2025",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.wav`,
    status,
    progressPercent: status === "COMPLETED" ? 100 : 0,
    uploadedAt: "2026-01-15T10:00:00Z",
  };
}

function hearing(...statuses: JobStatus[]) {
  return hearingOf(statuses.map((status, i) => job(`j${i + 1}`, status)));
}

describe("headerStatus", () => {
  // The Hearings list says "Drafting decision" for a hearing with notes or answers and no stored
  // decision, and "Needs review" for passages to check (D3): the header says the same.
  it.each([
    ["work and nothing to check", true, 0, "drafting"],
    ["work and passages to check", true, 3, "drafting"],
    ["passages to check and no work", false, 3, "review"],
    ["neither", false, 0, "draft"],
  ] as const)("agrees with the Hearings list: %s", (_, started, toCheck, word) => {
    const done = hearing("COMPLETED");
    done.days[0].accuracy = {
      confidenceScore: 93,
      wordsTranscribed: 100,
      lowConfidenceCount: toCheck,
      confidenceThreshold: 70,
      hasCorrections: false,
      hasBaseline: false,
    };
    for (const decision of [null, "none"] as const) {
      expect(headerStatus(done, decision, { started }).status).toBe(word);
    }
    // A stored decision's own state still decides.
    expect(headerStatus(done, "issued", { started }).status).toBe("issued");
  });

  it("does not guess at passages to check before every day is read", () => {
    expect(headerStatus(hearing("COMPLETED")).status).toBe("draft");
  });

  it("is Draft for the live dictation, which has no hearing record", () => {
    expect(headerStatus(null)).toEqual({ status: "draft", notes: [] });
  });

  it("is Draft for a hearing with no days", () => {
    expect(headerStatus({ ...hearing("COMPLETED"), days: [] })).toEqual({
      status: "draft",
      notes: [],
    });
  });

  it.each([
    ["one day done", ["COMPLETED"], "draft", []],
    ["one day waiting to start", ["PENDING"], "transcribing", []],
    ["one day running", ["PROCESSING"], "transcribing", []],
    ["one day failed", ["FAILED"], "attention", ["1 day failed"]],
    ["all days done", ["COMPLETED", "COMPLETED"], "draft", []],
    ["one running, none done", ["PROCESSING", "PENDING"], "transcribing", []],
    [
      "one done and one running",
      ["COMPLETED", "PROCESSING"],
      "transcribing",
      ["1 of 2 days complete"],
    ],
    [
      "one done and one failed",
      ["COMPLETED", "FAILED"],
      "attention",
      ["1 of 2 days complete", "1 day failed"],
    ],
    [
      "a failure outranks a day still running (D3)",
      ["FAILED", "PROCESSING"],
      "attention",
      ["1 day failed"],
    ],
    [
      "two failed of three",
      ["FAILED", "FAILED", "COMPLETED"],
      "attention",
      ["1 of 3 days complete", "2 days failed"],
    ],
  ] as [
    string,
    JobStatus[],
    string,
    string[],
  ][])("%s", (_name, statuses, status, notes) => {
    const result = headerStatus(hearing(...statuses));
    expect(result.status).toBe(status);
    expect(result.notes.map((note) => note.text)).toEqual(notes);
  });

  it("marks a failure note as an error and a progress note as neutral", () => {
    const result = headerStatus(hearing("COMPLETED", "FAILED"));
    expect(result.notes.map((note) => note.tone)).toEqual(["neutral", "error"]);
  });

  it("counts recordings, not days, when two recordings share a date (live wording)", () => {
    const shared = hearingOf(
      [job("a", "COMPLETED"), job("b", "FAILED")],
      ["2026-11-10", "2026-11-10"]
    );
    expect(headerStatus(shared).notes.map((note) => note.text)).toEqual([
      "1 of 2 recordings complete",
      "1 recording failed",
    ]);
  });

  it("never says Issued", () => {
    for (const statuses of [["COMPLETED"], ["FAILED"], ["PROCESSING"]]) {
      expect(
        headerStatus(hearing(...(statuses as JobStatus[]))).status
      ).not.toBe("issued");
    }
  });
});

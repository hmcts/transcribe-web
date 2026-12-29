import { afterEach, describe, expect, it, vi } from "vitest";
import {
  daysCompleteNote,
  HEARING_STATUS_LABEL,
  HEARING_STATUS_ORDER,
  STATUS_SORT_RANK,
  statusOf,
  statusOfDictation,
  statusOfRecording,
} from "@/lib/hearings/status";
import type {
  DecisionState,
  HearingStatus,
  RecordingState,
} from "@/lib/hearings/types";
import { dayStatusNotes, hearingRow } from "@/lib/recording/hearing-rows";
import type { HearingSummary, JobStatus } from "@/lib/recording/types";

const PHASE_1_STATUSES: HearingStatus[] = [
  "draft",
  "transcribing",
  "attention",
  "issued",
];

const day = (status: string, n = 1, hearingDate = `2026-12-0${n}`) => ({
  status,
  hearingDate,
});

afterEach(() => vi.restoreAllMocks());

describe("the vocabulary", () => {
  it("is the seven words, in order", () => {
    expect(HEARING_STATUS_ORDER).toEqual([
      "draft",
      "transcribing",
      "review",
      "drafting",
      "ready",
      "issued",
      "attention",
    ]);
    expect(HEARING_STATUS_ORDER.map((s) => HEARING_STATUS_LABEL[s])).toEqual([
      "Draft",
      "Transcribing",
      "Needs review",
      "Drafting decision",
      "Ready to issue",
      "Issued",
      "Needs attention",
    ]);
  });

  it("has a label for every status and no other", () => {
    expect(Object.keys(HEARING_STATUS_LABEL).sort()).toEqual(
      [...HEARING_STATUS_ORDER].sort()
    );
  });

  it("uses none of the old words", () => {
    const old = [
      "done",
      "to review",
      "pending",
      "processing",
      "processing…",
      "completed",
      "failed",
      "—",
      "",
    ];
    for (const label of Object.values(HEARING_STATUS_LABEL)) {
      expect(old).not.toContain(label.toLowerCase());
    }
  });

  it("sorts by vocabulary order, not alphabetically", () => {
    expect(STATUS_SORT_RANK).toEqual({
      draft: 0,
      transcribing: 1,
      review: 2,
      drafting: 3,
      ready: 4,
      issued: 5,
      attention: 6,
    });
    const sorted = [...HEARING_STATUS_ORDER].sort(
      (a, b) => STATUS_SORT_RANK[a] - STATUS_SORT_RANK[b]
    );
    expect(sorted).toEqual(HEARING_STATUS_ORDER);
    // The prototype's internal keys sort alphabetically by accident.
    expect([...HEARING_STATUS_ORDER].sort()).not.toEqual(HEARING_STATUS_ORDER);
  });
});

describe("mapping table, dictation rows", () => {
  it("row 1: the Done tag is Issued", () => {
    expect(statusOfDictation({ tags: ["Done"] })).toEqual({
      status: "issued",
      failureNote: null,
    });
  });

  it("row 1: the tag matches as the live code does (case, spaces, among others)", () => {
    expect(
      statusOfDictation({ tags: ["Case management", " done "] }).status
    ).toBe("issued");
    expect(statusOfDictation({ tags: ["DONE"] }).status).toBe("issued");
  });

  it("row 2: no Done tag is Draft", () => {
    expect(statusOfDictation({ tags: [] })).toEqual({
      status: "draft",
      failureNote: null,
    });
    expect(statusOfDictation({ tags: ["Case management"] }).status).toBe(
      "draft"
    );
  });

  it("row 2: missing tags are Draft, not an error", () => {
    expect(statusOfDictation({}).status).toBe("draft");
    expect(statusOfDictation({ tags: null }).status).toBe("draft");
  });
});

describe("mapping table, single-day recording rows", () => {
  it.each([
    [3, "PENDING", "transcribing"],
    [4, "PROCESSING", "transcribing"],
    [5, "COMPLETED", "draft"],
    [6, "FAILED", "attention"],
  ])("row %i: job %s shows %s", (_row, status, expected) => {
    expect(statusOfRecording({ status }).status).toBe(expected);
  });

  it("row 6: the failure note is the job's error message when present", () => {
    expect(
      statusOfRecording({ status: "FAILED", errorMessage: "Audio unreadable" })
    ).toEqual({ status: "attention", failureNote: "Audio unreadable" });
    expect(statusOfRecording({ status: "FAILED" }).failureNote).toBeNull();
    expect(
      statusOfRecording({ status: "FAILED", errorMessage: "" }).failureNote
    ).toBeNull();
  });

  it("a one-day hearing with days listed as one is read from its status", () => {
    expect(
      statusOfRecording({ status: "COMPLETED", days: [day("COMPLETED")] })
        .status
    ).toBe("draft");
  });

  it("only a failure has a note", () => {
    for (const status of ["PENDING", "PROCESSING", "COMPLETED"]) {
      expect(statusOfRecording({ status }).failureNote).toBeNull();
    }
  });
});

describe("mapping table, several-day recording rows", () => {
  it("row 7: any failed day is Needs attention, hearing status partial", () => {
    const result = statusOfRecording({
      status: "COMPLETED",
      days: [day("COMPLETED", 1), day("FAILED", 2), day("COMPLETED", 3)],
    });
    expect(result).toEqual({
      status: "attention",
      failureNote: "1 day failed",
    });
  });

  it("row 7: every day failed", () => {
    expect(
      statusOfRecording({
        status: "FAILED",
        days: [day("FAILED", 1), day("FAILED", 2)],
      })
    ).toEqual({ status: "attention", failureNote: "2 days failed" });
  });

  it("row 7: a failed day beside one still running beats the processing roll-up", () => {
    expect(
      statusOfRecording({
        status: "PROCESSING",
        days: [day("FAILED", 1), day("PROCESSING", 2)],
      }).status
    ).toBe("attention");
    expect(
      statusOfRecording({
        status: "PENDING",
        days: [day("FAILED", 1), day("PENDING", 2)],
      }).status
    ).toBe("attention");
  });

  it("row 7: says recordings when two share a date", () => {
    expect(
      statusOfRecording({
        status: "COMPLETED",
        days: [
          day("COMPLETED", 1, "2026-12-01"),
          day("FAILED", 2, "2026-12-01"),
        ],
      }).failureNote
    ).toBe("1 recording failed");
  });

  it("row 7: a failed roll-up with no failed day listed still needs attention", () => {
    expect(
      statusOfRecording({
        status: "FAILED",
        errorMessage: "Could not transcribe",
        days: [day("COMPLETED", 1), day("COMPLETED", 2)],
      })
    ).toEqual({ status: "attention", failureNote: "Could not transcribe" });
  });

  it.each([
    ["processing", "PROCESSING", ["COMPLETED", "PROCESSING"]],
    ["pending", "PENDING", ["COMPLETED", "PENDING"]],
    ["processing beside pending", "PROCESSING", ["PENDING", "PROCESSING"]],
  ])("row 8: %s is Transcribing", (_name, status, statuses) => {
    const result = statusOfRecording({
      status,
      days: statuses.map((s, i) => day(s, i + 1)),
    });
    expect(result).toEqual({ status: "transcribing", failureNote: null });
  });

  it("row 9: all days complete is Draft", () => {
    expect(
      statusOfRecording({
        status: "COMPLETED",
        days: [day("COMPLETED", 1), day("COMPLETED", 2), day("COMPLETED", 3)],
      })
    ).toEqual({ status: "draft", failureNote: null });
  });

  it("ignores statusLabel: it is the Transcripts table's, not this list's", () => {
    const withLabel = {
      status: "COMPLETED",
      statusLabel: "2 of 3 days complete",
      days: [day("COMPLETED", 1), day("COMPLETED", 2), day("COMPLETED", 3)],
    };
    expect(statusOfRecording(withLabel).status).toBe("draft");
  });
});

describe("mapping table, row 10: a status the web does not know", () => {
  it("is Transcribing, never blank, and warns once per value", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const first = statusOfRecording({ status: "QUEUED_FOR_RETRY" });
    const second = statusOfRecording({ status: "QUEUED_FOR_RETRY" });
    expect(first).toEqual({ status: "transcribing", failureNote: null });
    expect(second.status).toBe("transcribing");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(HEARING_STATUS_LABEL[first.status]).toBe("Transcribing");
  });

  it("covers an empty, odd-cased or missing value", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(statusOfRecording({ status: "" }).status).toBe("transcribing");
    expect(statusOfRecording({ status: "completed" }).status).toBe(
      "transcribing"
    );
    expect(
      statusOfRecording({ status: undefined as unknown as string }).status
    ).toBe("transcribing");
  });

  it("an unknown day among complete ones is Transcribing", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(
      statusOfRecording({
        status: "COMPLETED",
        days: [day("COMPLETED", 1), day("SOMETHING_NEW", 2)],
      }).status
    ).toBe("transcribing");
  });

  it("an unknown day does not hide a failed one", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(
      statusOfRecording({
        status: "COMPLETED",
        days: [day("FAILED", 1), day("SOMETHING_NEW", 2)],
      }).status
    ).toBe("attention");
  });

  it("does not throw on an unknown hearing-level status string", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const status of ["partial", "unknown", "null", "0"]) {
      expect(() => statusOfRecording({ status })).not.toThrow();
    }
  });
});

describe("the adapters agree with the live hearing rows", () => {
  const summary = (
    status: HearingSummary["status"],
    statuses: JobStatus[]
  ): HearingSummary => ({
    id: "h1",
    caseReference: "PA/01234/2026",
    tribunal: "IAC",
    status,
    dayCount: statuses.length,
    daysComplete: statuses.filter((s) => s === "COMPLETED").length,
    daysFailed: statuses.filter((s) => s === "FAILED").length,
    days: statuses.map((s, i) => ({
      jobId: `j${i + 1}`,
      dayNumber: i + 1,
      hearingDate: `2026-12-0${i + 1}`,
      audioFileName: `day${i + 1}.mp3`,
      status: s,
      progressPercent: s === "COMPLETED" ? 100 : 40,
      uploadedAt: `2026-12-0${i + 1}T10:00:00Z`,
    })) as HearingSummary["days"],
  });

  it.each([
    ["one day pending", "processing", ["PENDING"], "transcribing"],
    ["one day processing", "processing", ["PROCESSING"], "transcribing"],
    ["one day complete", "completed", ["COMPLETED"], "draft"],
    ["one day failed", "failed", ["FAILED"], "attention"],
    [
      "several days, all complete",
      "completed",
      ["COMPLETED", "COMPLETED"],
      "draft",
    ],
    [
      "several days, one running",
      "processing",
      ["COMPLETED", "PROCESSING"],
      "transcribing",
    ],
    [
      "several days, one pending",
      "processing",
      ["COMPLETED", "PENDING"],
      "transcribing",
    ],
    ["several days, partial", "partial", ["COMPLETED", "FAILED"], "attention"],
    ["several days, all failed", "failed", ["FAILED", "FAILED"], "attention"],
    [
      "several days, failed beside running",
      "processing",
      ["FAILED", "PROCESSING"],
      "attention",
    ],
  ] as const)("%s", (_name, hearingStatus, statuses, expected) => {
    const row = hearingRow(summary(hearingStatus, [...statuses]));
    const result = statusOfRecording({
      status: row.status,
      days: row.days,
      errorMessage: row.errorMessage,
    });
    expect(result.status).toBe(expected);
    // Same wording as the note under the live badge.
    const failedNote = dayStatusNotes(row).find((n) => n.tone === "error");
    // The progress note says the same as the live note.
    expect(daysCompleteNote(row.days)).toBe(
      dayStatusNotes(row).find((n) => n.tone === "neutral")?.text ?? null
    );
    if (row.days && expected === "attention") {
      expect(result.failureNote).toBe(failedNote?.text);
    }
  });
});

describe("Phase 1 reach", () => {
  it("the adapters only ever return draft, transcribing, attention, issued", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const jobStatuses = ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "X"];
    const seen = new Set<HearingStatus>();
    for (const tags of [[], ["Done"], ["Other"], null]) {
      seen.add(statusOfDictation({ tags }).status);
    }
    for (const status of jobStatuses) {
      seen.add(statusOfRecording({ status }).status);
      for (const a of jobStatuses) {
        for (const b of jobStatuses) {
          seen.add(
            statusOfRecording({ status, days: [day(a, 1), day(b, 2)] }).status
          );
        }
      }
    }
    for (const status of seen) expect(PHASE_1_STATUSES).toContain(status);
    expect([...seen].sort()).toEqual([...PHASE_1_STATUSES].sort());
  });
});

describe("statusOf: Phase 2 order", () => {
  const decisions: DecisionState[] = ["none", "draft", "ready", "issued"];
  const recordings: RecordingState[] = [
    "none",
    "processing",
    "ready",
    "failed",
  ];
  const reviewCounts = [0, 3, null];

  // The order, written out independently of the implementation.
  function expected(
    decision: DecisionState,
    recording: RecordingState,
    failed: boolean,
    reviewCount: number | null
  ): HearingStatus {
    const rules: [boolean, HearingStatus][] = [
      [decision === "issued", "issued"],
      [failed || recording === "failed", "attention"],
      [decision === "ready", "ready"],
      [decision === "draft", "drafting"],
      [recording === "ready" && (reviewCount ?? 0) > 0, "review"],
      [recording === "processing", "transcribing"],
    ];
    return rules.find(([applies]) => applies)?.[1] ?? "draft";
  }

  it("covers every combination of decision, recording, failed and review count", () => {
    let count = 0;
    for (const decision of decisions) {
      for (const recording of recordings) {
        for (const failed of [false, true]) {
          for (const reviewCount of reviewCounts) {
            expect(
              statusOf({ decision, recording, failed, reviewCount }),
              JSON.stringify({ decision, recording, failed, reviewCount })
            ).toBe(expected(decision, recording, failed, reviewCount));
            count += 1;
          }
        }
      }
    }
    expect(count).toBe(4 * 4 * 2 * 3);
  });

  it("reaches all seven statuses", () => {
    const seen = new Set<HearingStatus>();
    for (const decision of decisions) {
      for (const recording of recordings) {
        for (const failed of [false, true]) {
          for (const reviewCount of reviewCounts) {
            seen.add(statusOf({ decision, recording, failed, reviewCount }));
          }
        }
      }
    }
    expect([...seen].sort()).toEqual([...HEARING_STATUS_ORDER].sort());
  });

  it("Issued is above Needs attention", () => {
    expect(
      statusOf({
        decision: "issued",
        recording: "failed",
        failed: true,
        reviewCount: 3,
      })
    ).toBe("issued");
    expect(
      statusOf({
        decision: "none",
        recording: "none",
        issued: true,
        reviewCount: null,
      })
    ).toBe("issued");
  });

  it("Ready to issue comes only from an explicit decision state", () => {
    expect(
      statusOf({ decision: "none", recording: "ready", reviewCount: 0 })
    ).toBe("draft");
    expect(
      statusOf({ decision: "draft", recording: "ready", reviewCount: 0 })
    ).toBe("drafting");
    expect(
      statusOf({ decision: "ready", recording: "ready", reviewCount: 0 })
    ).toBe("ready");
  });

  it("a decision ready while a new day transcribes is Ready to issue", () => {
    expect(
      statusOf({
        decision: "ready",
        recording: "processing",
        reviewCount: null,
      })
    ).toBe("ready");
  });

  it("Drafting decision is above Needs review is above Transcribing", () => {
    expect(
      statusOf({ decision: "draft", recording: "ready", reviewCount: 6 })
    ).toBe("drafting");
    expect(
      statusOf({ decision: "none", recording: "ready", reviewCount: 21 })
    ).toBe("review");
    expect(
      statusOf({
        decision: "draft",
        recording: "processing",
        reviewCount: null,
      })
    ).toBe("drafting");
    expect(
      statusOf({ decision: "none", recording: "processing", reviewCount: 21 })
    ).toBe("transcribing");
  });

  it("a failed recording with notes is Needs attention", () => {
    expect(
      statusOf({ decision: "none", recording: "failed", reviewCount: null })
    ).toBe("attention");
    expect(
      statusOf({
        decision: "none",
        recording: "ready",
        failed: true,
        reviewCount: 3,
      })
    ).toBe("attention");
  });

  it("an unknown review count (null) never means Needs review", () => {
    expect(
      statusOf({ decision: "none", recording: "ready", reviewCount: null })
    ).toBe("draft");
  });

  it("an unrecognised input falls to Draft, never blank or a throw", () => {
    const odd = {
      decision: "something" as DecisionState,
      recording: "else" as RecordingState,
      reviewCount: Number.NaN,
    };
    expect(statusOf(odd)).toBe("draft");
    expect(HEARING_STATUS_LABEL[statusOf(odd)]).toBe("Draft");
  });
});

describe("daysCompleteNote (parity P-2)", () => {
  const day = (status: string, hearingDate = "2026-12-01") => ({
    status,
    hearingDate,
  });

  it("counts the complete days while some are still to finish", () => {
    expect(
      daysCompleteNote([
        day("COMPLETED", "2026-12-01"),
        day("COMPLETED", "2026-12-02"),
        day("PROCESSING", "2026-12-03"),
      ])
    ).toBe("2 of 3 days complete");
  });

  it("says recordings when two share a date", () => {
    expect(daysCompleteNote([day("COMPLETED"), day("PENDING")])).toBe(
      "1 of 2 recordings complete"
    );
  });

  it("is null for no days, one day, none complete, or all complete", () => {
    expect(daysCompleteNote(null)).toBeNull();
    expect(daysCompleteNote([day("COMPLETED")])).toBeNull();
    expect(
      daysCompleteNote([day("PROCESSING", "a"), day("PENDING", "b")])
    ).toBeNull();
    expect(
      daysCompleteNote([day("COMPLETED", "a"), day("COMPLETED", "b")])
    ).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-549b, D29: the hearing summary API's contract (the runtime shape check
// and the fetch) and its mapping to HearingListItem, with every status coming
// from statusOf. The field names are those of backend-17's response models.

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({
  apiClient: { request: (...args: unknown[]) => request(...args) },
}));

import { matchesSearch } from "@/lib/hearings/search-terms";
import { HEARING_STATUS_LABEL } from "@/lib/hearings/status";
import {
  buildSummaryItems,
  NO_REFERENCE_LABEL,
  summaryItemToListItem,
} from "@/lib/hearings/summary-adapter";
import {
  fetchHearingSummary,
  parseSummaryItem,
  parseSummaryPage,
  SUMMARY_PAGE_SIZE,
  type SummaryItem,
} from "@/lib/hearings/summary-api";
import { hearingRow as liveHearingRow } from "@/lib/recording/hearing-rows";
import type { HearingSummary } from "@/lib/recording/types";
import type { TranscriptionMetadata } from "@/src/api/generated/models/TranscriptionMetadata";

// ─── fixtures ─────────────────────────────────────────────────────────────────

const NOW = new Date("2026-12-17T12:00:00Z");

type Over = {
  recording?: Partial<SummaryItem["recording"]>;
  decision?: Partial<SummaryItem["decision"]>;
} & Omit<Partial<SummaryItem>, "recording" | "decision">;

/** A hearing the API returns (the shape of `SummaryItem` in routes_hearing_records.py). */
function hearingItem(over: Over = {}): SummaryItem {
  const { recording, decision, ...rest } = over;
  return {
    id: "h1",
    kind: "hearing",
    case_reference: "PA/00001/2026",
    created_at: "2026-12-10T09:00:00Z",
    updated_at: "2026-12-10T10:00:00Z",
    last_activity_at: "2026-12-16T15:30:00Z",
    hearing_date: "2026-12-09",
    template: { id: "t1", name: "Decision template" },
    recording: {
      state: "ready",
      days: 1,
      days_complete: 1,
      days_failed: 0,
      days_processing: 0,
      progress_percent: null,
      duration_seconds: 3600,
      passages_to_check: 0,
      ...recording,
    },
    notes: null,
    decision: { state: "none", missing: null, source: null, ...decision },
    status: "draft",
    ...rest,
  };
}

function dictationItem(over: Over = {}): SummaryItem {
  return hearingItem({
    id: "d1",
    kind: "dictation",
    case_reference: "Smith v SSHD",
    hearing_date: null,
    template: { id: null, name: "Short form" },
    recording: {
      state: "none",
      days: 0,
      days_complete: 0,
      days_failed: 0,
      days_processing: 0,
      duration_seconds: null,
      passages_to_check: null,
    },
    decision: { state: "draft", missing: null, source: "dictation" },
    status: "drafting",
    ...over,
  });
}

const live = (
  over: Partial<TranscriptionMetadata> = {}
): TranscriptionMetadata => ({
  id: "d1",
  title: "Short form: Smith v SSHD",
  created_datetime: "2026-12-16T09:30:00Z",
  updated_datetime: "2026-12-16T09:40:00Z",
  is_showable_in_ui: true,
  tags: ["Face to face"],
  document_blob_path: "docs/d1.docx",
  ...over,
});

const map = (
  item: SummaryItem,
  dictations: TranscriptionMetadata[] = [],
  workspaceOn = false
) =>
  summaryItemToListItem(item, {
    dictations: new Map(dictations.map((d) => [d.id, d])),
    now: NOW,
    workspaceOn,
  });

/** The Phase 1 recordings list's hearing, which carries what the summary does not (file names, the job, the days' dates, the error text). */
const liveRecording = (over: Partial<HearingSummary> = {}) => {
  const summary = {
    id: "h1",
    caseReference: "PA/00001/2026",
    tribunal: "IAC",
    status: "completed",
    dayCount: 1,
    daysComplete: 1,
    daysFailed: 0,
    days: [
      {
        jobId: "job-1",
        dayNumber: 1,
        hearingDate: "2026-12-01",
        audioFileName: "morning.mp3",
        status: "COMPLETED",
        progressPercent: 100,
        uploadedAt: "2026-12-01T18:00:00Z",
      },
    ],
    ...over,
  } as unknown as HearingSummary;
  return { row: liveHearingRow(summary), updatedAt: null };
};
const mapWithLive = (
  item: SummaryItem,
  live: ReturnType<typeof liveRecording>
) =>
  summaryItemToListItem(item, {
    dictations: new Map(),
    recordings: new Map([[item.id, live]]),
    now: NOW,
  });

beforeEach(() => {
  request.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── the status table (D3 through statusOf) ───────────────────────────────────

describe("the status of a row comes from statusOf with the full inputs", () => {
  const table: [string, SummaryItem, keyof typeof HEARING_STATUS_LABEL][] = [
    [
      "a ready recording with 6 words and a decision draft is Drafting decision",
      hearingItem({
        notes: { words: 6, sections: 1 },
        decision: { state: "draft", source: "decision", missing: 2 },
        status: "drafting",
      }),
      "drafting",
    ],
    [
      "a failed recording with notes is Needs attention",
      hearingItem({
        recording: { state: "failed", days_failed: 1, days_complete: 0 },
        notes: { words: 40, sections: 2 },
        status: "attention",
      }),
      "attention",
    ],
    [
      "a decision ready while a day is still transcribing is Ready to issue",
      hearingItem({
        recording: {
          state: "processing",
          days: 2,
          days_complete: 1,
          days_processing: 1,
        },
        decision: { state: "ready", source: "decision" },
        status: "ready",
      }),
      "ready",
    ],
    [
      "an issued decision beats an old failed day",
      hearingItem({
        recording: {
          state: "partial",
          days: 2,
          days_failed: 1,
          days_complete: 1,
        },
        decision: { state: "issued", source: "decision" },
        status: "issued",
      }),
      "issued",
    ],
    [
      "one failed and one complete day is Needs attention",
      hearingItem({
        recording: {
          state: "partial",
          days: 2,
          days_failed: 1,
          days_complete: 1,
        },
        status: "attention",
      }),
      "attention",
    ],
    [
      "a ready recording with passages to check is Needs review",
      hearingItem({
        recording: { state: "ready", passages_to_check: 3 },
        status: "review",
      }),
      "review",
    ],
    [
      "a ready recording whose count is not known yet is Draft, never Needs review",
      hearingItem({
        recording: { state: "ready", passages_to_check: null },
        status: "draft",
      }),
      "draft",
    ],
    [
      "a recording being transcribed is Transcribing",
      hearingItem({
        recording: {
          state: "processing",
          days_complete: 0,
          days_processing: 1,
          progress_percent: 40,
        },
        status: "transcribing",
      }),
      "transcribing",
    ],
    [
      "passages to check do not outrank a decision in draft",
      hearingItem({
        recording: { passages_to_check: 5 },
        decision: { state: "draft", source: "decision" },
        status: "drafting",
      }),
      "drafting",
    ],
    [
      "notes alone, with no decision, are a decision being drafted",
      hearingItem({ notes: { words: 12, sections: 1 }, status: "drafting" }),
      "drafting",
    ],
    [
      "answers the counts do not show: the API says drafting, so it is a draft",
      hearingItem({ status: "drafting" }),
      "drafting",
    ],
    [
      "a hearing with nothing yet is Draft",
      hearingItem({
        recording: { state: "none", days: 0, days_complete: 0 },
        status: "draft",
      }),
      "draft",
    ],
    ["a submitted dictation is Drafting decision", dictationItem(), "drafting"],
    [
      "a dictation with the Done tag is Issued",
      dictationItem({
        decision: { state: "issued", missing: null, source: "dictation" },
        status: "issued",
      }),
      "issued",
    ],
  ];

  it.each(table)("%s", (_name, item, expected) => {
    const row = map(item);
    expect(row.status).toBe(expected);
    // The adapter and the server agree on every row of the table.
    expect(row.status).toBe(item.status);
    expect(HEARING_STATUS_LABEL[row.status]).toBeTruthy();
  });
});

// ─── the row ──────────────────────────────────────────────────────────────────

describe("how a hearing row is deleted (D4)", () => {
  it("a hearing with no recording day goes through the hearing-records route", () => {
    const row = map(
      hearingItem({ recording: { state: "none", days: 0, days_complete: 0 } })
    );
    expect(row.deleteVia).toBe("hearing-record");
  });

  it("a hearing with a day keeps the recording route", () => {
    expect(map(hearingItem()).deleteVia).toBeUndefined();
  });

  it("carries whether a version was issued, also for a draft after a new version (DIAAT-542)", () => {
    const reopened = map(
      hearingItem({
        decision: {
          state: "draft",
          source: "decision",
          has_issued_version: true,
        },
      })
    );
    expect(reopened.decision.hasIssuedVersion).toBe(true);
    expect(map(hearingItem()).decision.hasIssuedVersion).toBe(false);
  });
});

describe("a hearing row", () => {
  it("carries the passages to check as the review count, the notes, the decision and the template", () => {
    const row = map(
      hearingItem({
        recording: { passages_to_check: 4 },
        notes: { words: 120, sections: 3 },
        decision: { state: "draft", missing: 2, source: "decision" },
        status: "drafting",
      })
    );
    expect(row).toMatchObject({
      key: "recording:h1",
      source: "recording",
      id: "h1",
      reference: "PA/00001/2026",
      templateName: "Decision template",
      date: "2026-12-09",
      updatedAt: "2026-12-16T15:30:00Z",
      recording: { state: "ready", reviewCount: 4, days: 1, daysComplete: 1 },
      notes: { words: 120, present: true },
      decision: { state: "draft", missing: 2, source: "decision" },
    });
  });

  it("keeps not-known as null and never turns it into zero", () => {
    const row = map(hearingItem({ recording: { passages_to_check: null } }));
    expect(row.recording.reviewCount).toBeNull();
  });

  it("marks a ready transcript with no passage count yet as pending, and nothing else", () => {
    const pending = map(
      hearingItem({ recording: { passages_to_check: null } })
    );
    expect(pending.recording.passagesPending).toBe(true);
    expect(pending.status).toBe("draft");
    expect(
      map(hearingItem({ recording: { passages_to_check: 0 } })).recording
        .passagesPending
    ).toBeUndefined();
    expect(
      map(hearingItem({ recording: { passages_to_check: 3 } })).recording
        .passagesPending
    ).toBeUndefined();
    expect(
      map(
        hearingItem({
          recording: { state: "processing", passages_to_check: null },
        })
      ).recording.passagesPending
    ).toBeUndefined();
    expect(map(dictationItem()).recording.passagesPending).toBeUndefined();
  });

  it("has no notes yet when the hearing has no workspace", () => {
    const row = map(hearingItem());
    expect(row.notes).toEqual({ words: 0, present: false });
  });

  it("shows the party only when the API sends it, and never invents one (D12)", () => {
    expect(map(hearingItem()).party).toBeNull();
    expect(map(hearingItem({ party: "Mr A" })).party).toBe("Mr A");
  });

  it("shows the same decision state in the icon as in the status when there are notes and no decision", () => {
    const row = map(
      hearingItem({
        notes: { words: 120, sections: 1 },
        status: "drafting",
      })
    );
    expect(row.status).toBe("drafting");
    expect(row.decision.state).toBe("draft");
    // Not a stored decision: the resume card ignores it.
    expect(row.decision.source).toBeNull();
  });

  it("says plainly when there is no reference to show", () => {
    expect(map(hearingItem({ case_reference: null })).reference).toBe(
      NO_REFERENCE_LABEL
    );
  });

  it("uses the day it was created when the hearing has no date of its own", () => {
    const row = map(hearingItem({ hearing_date: null }));
    expect(row.date).toBe("2026-12-10");
  });

  it("passes the progress of a recording in flight, and no invented stage or start time", () => {
    const row = map(
      hearingItem({
        recording: {
          state: "processing",
          days_complete: 0,
          days_processing: 1,
          progress_percent: 55,
        },
      })
    );
    expect(row.recording.state).toBe("processing");
    expect(row.recording.progress).toBe(55);
    expect(row.recording.job).toBeUndefined();
  });

  it("reads some days failed and some not as failed, with the day counts for the icon", () => {
    const row = map(
      hearingItem({
        recording: {
          state: "partial",
          days: 3,
          days_complete: 2,
          days_failed: 1,
        },
      })
    );
    expect(row.recording).toMatchObject({
      state: "failed",
      days: 3,
      daysComplete: 2,
      daysFailed: 1,
    });
    expect(row.failureNote).toBe("1 day failed");
    expect(row.progressNote).toBe("2 of 3 days complete");
  });

  it("has no day notes for a one-day hearing or when all days are complete", () => {
    expect(map(hearingItem()).progressNote).toBeNull();
    expect(
      map(
        hearingItem({
          recording: { days: 2, days_complete: 2 },
        })
      ).progressNote
    ).toBeNull();
    expect(map(hearingItem()).failureNote).toBeNull();
  });

  it("opens the old page, or the workspace's Transcript tab with hearing_workspace on", () => {
    expect(map(hearingItem()).open).toEqual({
      kind: "href",
      href: "/recording/jobs/h1",
    });
    expect(map(hearingItem(), [], true).open).toEqual({
      kind: "href",
      href: "/hearing/h1/transcript",
    });
  });

  it("keeps Phase 1 row actions: delete only, no rename and no issuing", () => {
    expect(map(hearingItem()).can).toEqual({
      rename: false,
      download: false,
      markIssued: false,
      delete: true,
    });
  });
});

describe("a hearing row enriched from the recordings list (BD-hearings-13-1)", () => {
  it("is found by an audio file name, which the summary does not carry", () => {
    const item = hearingItem();
    expect(matchesSearch(map(item), "morning.mp3", NOW)).toBe(false);
    const row = mapWithLive(item, liveRecording());
    expect(row.audioFileNames).toEqual(["morning.mp3"]);
    expect(matchesSearch(row, "morning.mp3", NOW)).toBe(true);
    // The status is still the summary's own.
    expect(row.status).toBe(map(item).status);
  });

  it("gives the first-to-last range of a hearing of several days, else the hearing's own date", () => {
    const multi = liveRecording({
      dayCount: 2,
      daysComplete: 2,
      days: [
        {
          jobId: "j1",
          dayNumber: 1,
          hearingDate: "2026-12-01",
          audioFileName: "d1.mp3",
          status: "COMPLETED",
          progressPercent: 100,
          uploadedAt: "2026-12-01T18:00:00Z",
        },
        {
          jobId: "j2",
          dayNumber: 2,
          hearingDate: "2026-12-03",
          audioFileName: "d2.mp3",
          status: "COMPLETED",
          progressPercent: 100,
          uploadedAt: "2026-12-03T18:00:00Z",
        },
      ],
    } as Partial<HearingSummary>);
    const ranged = mapWithLive(hearingItem(), multi);
    expect(ranged.dateLabel).toContain("1");
    expect(ranged.dateLabel).not.toBe(map(hearingItem()).dateLabel);
    expect(ranged.date).toBe("2026-12-03");
    // One day: the summary's own date stays.
    expect(mapWithLive(hearingItem(), liveRecording()).dateLabel).toBe(
      map(hearingItem()).dateLabel
    );
  });

  it("takes the in-flight job for the Today card only while the summary says processing", () => {
    const processing = liveRecording({
      status: "processing",
      days: [
        {
          jobId: "j1",
          dayNumber: 1,
          hearingDate: "2026-12-01",
          audioFileName: "a.mp3",
          status: "PROCESSING",
          progressPercent: 40,
          uploadedAt: "2026-12-17T11:50:00Z",
          audioDurationSeconds: 1800,
        },
      ],
    } as Partial<HearingSummary>);
    const inFlight = hearingItem({
      recording: {
        state: "processing",
        days_complete: 0,
        days_processing: 1,
        progress_percent: 40,
      },
    });
    expect(mapWithLive(inFlight, processing).recording.job).toMatchObject({
      uploadedAt: "2026-12-17T11:50:00Z",
      audioDurationSeconds: 1800,
    });
    // The summary already says ready: a stale job of the live list is not carried.
    expect(
      mapWithLive(hearingItem(), processing).recording.job
    ).toBeUndefined();
  });

  it("says the job's error text for a failed day, else the day count", () => {
    const failedItem = hearingItem({
      recording: {
        state: "failed",
        days_complete: 0,
        days_failed: 1,
      },
      status: "attention",
    });
    const failedLive = liveRecording({
      status: "failed",
      days: [
        {
          jobId: "j1",
          dayNumber: 1,
          hearingDate: "2026-12-01",
          audioFileName: "a.mp3",
          status: "FAILED",
          progressPercent: 0,
          uploadedAt: "2026-12-01T18:00:00Z",
          errorMessage: "The audio could not be read",
        },
      ],
    } as Partial<HearingSummary>);
    expect(mapWithLive(failedItem, failedLive).failureNote).toBe(
      "The audio could not be read"
    );
    expect(map(failedItem).failureNote).toBe("1 day failed");
    // No failure on the summary: no note, whatever the live list says.
    expect(mapWithLive(hearingItem(), failedLive).failureNote).toBeNull();
  });
});

describe("a dictation row", () => {
  it("borrows the live row for tags, document and the preview, and keeps its own key", () => {
    const row = map(dictationItem(), [live()]);
    expect(row).toMatchObject({
      key: "dictation:d1",
      source: "dictation",
      reference: "Short form: Smith v SSHD",
      hearingTypes: ["Face to face"],
      open: { kind: "sheet" },
      templateName: "Short form",
      status: "drafting",
      decision: { state: "draft", source: "dictation", hasDocument: true },
    });
    expect(row.meeting?.id).toBe("d1");
    expect(row.can.markIssued).toBe(true);
  });

  it("is issued the moment the live list says Done, before the summary is read again", () => {
    const row = map(dictationItem(), [live({ tags: ["Done"] })]);
    expect(row.status).toBe("issued");
    expect(row.decision.state).toBe("issued");
  });

  it("is not issued when the live list says it was reopened, even before the summary catches up", () => {
    const row = map(
      dictationItem({
        decision: { state: "issued", missing: null, source: "dictation" },
        status: "issued",
      }),
      [live({ tags: [] })]
    );
    expect(row.status).toBe("drafting");
  });

  it("takes the issued state of a stored decision from the decision, not the Done tag", () => {
    // Issued through the decision status endpoint: the Done tag is not set, and the row is issued.
    const issued = map(
      dictationItem({
        decision: { state: "issued", missing: null, source: "decision" },
      }),
      [live({ tags: [] })]
    );
    expect(issued.decision.state).toBe("issued");
    expect(issued.status).toBe("issued");
    // Reopened through it: the Done tag is still on the live row, and the row is not issued.
    const reopened = map(
      dictationItem({
        decision: { state: "draft", missing: null, source: "decision" },
      }),
      [live({ tags: ["Done"] })]
    );
    expect(reopened.decision.state).toBe("draft");
    expect(reopened.status).not.toBe("issued");
  });

  it("still lists a dictation the live list has not loaded yet, openable in the preview", () => {
    const row = map(dictationItem());
    expect(row.key).toBe("dictation:d1");
    expect(row.reference).toBe("Smith v SSHD");
    expect(row.meeting?.id).toBe("d1");
    expect(row.open).toEqual({ kind: "sheet" });
  });
});

describe("the list", () => {
  it("never merges a hearing and a dictation with the same reference (D20)", () => {
    const rows = buildSummaryItems(
      [
        hearingItem({ id: "h1", case_reference: "SAME/1" }),
        dictationItem({ id: "d1", case_reference: "SAME/1" }),
      ],
      { dictations: new Map(), now: NOW }
    );
    expect(rows.map((row) => row.key)).toEqual([
      "recording:h1",
      "dictation:d1",
    ]);
  });

  it("keeps the API's order", () => {
    const rows = buildSummaryItems(
      [hearingItem({ id: "b" }), hearingItem({ id: "a" })],
      { dictations: new Map(), now: NOW }
    );
    expect(rows.map((row) => row.id)).toEqual(["b", "a"]);
  });
});

// ─── the shape check ──────────────────────────────────────────────────────────

describe("the runtime shape check", () => {
  it("accepts what the API returns", () => {
    expect(
      parseSummaryPage({
        items: [hearingItem(), dictationItem()],
        total: 2,
        limit: 100,
        offset: 0,
      })
    ).toEqual({ items: [hearingItem(), dictationItem()], total: 2 });
  });

  it("keeps has_issued_version from the API, so a reopened hearing's delete can warn (DIAAT-542)", () => {
    const reopened = hearingItem({
      decision: {
        state: "draft",
        source: "decision",
        has_issued_version: true,
      },
    });
    const page = parseSummaryPage({ items: [reopened], total: 1 });
    expect(page?.items[0].decision.has_issued_version).toBe(true);
    expect(map(page?.items[0] as SummaryItem).decision.hasIssuedVersion).toBe(
      true
    );
  });

  it.each([
    ["not an object", "x"],
    ["no items", { total: 0 }],
    ["items not a list", { items: {}, total: 0 }],
    ["no total", { items: [] }],
  ])("refuses a body that is %s", (_name, body) => {
    expect(parseSummaryPage(body)).toBeNull();
  });

  it("refuses the whole page when one item is not usable, rather than list a row short", () => {
    const broken = { ...hearingItem(), recording: undefined };
    expect(
      parseSummaryPage({ items: [hearingItem(), broken], total: 2 })
    ).toBeNull();
  });

  it("refuses an item with no id, an unknown kind or a count that is not a number", () => {
    expect(parseSummaryItem({ ...hearingItem(), id: "" })).toBeNull();
    expect(parseSummaryItem({ ...hearingItem(), kind: "decision" })).toBeNull();
    expect(
      parseSummaryItem({
        ...hearingItem(),
        recording: { ...hearingItem().recording, days: "2" },
      })
    ).toBeNull();
    expect(
      parseSummaryItem({
        ...hearingItem(),
        recording: { ...hearingItem().recording, passages_to_check: -1 },
      })
    ).toBeNull();
  });

  it("turns a state it does not know into the safe one instead of failing", () => {
    const parsed = parseSummaryItem({
      ...hearingItem(),
      status: "archived",
      recording: { ...hearingItem().recording, state: "paused" },
      decision: { state: "approved", missing: null, source: "somewhere" },
    });
    expect(parsed?.status).toBe("draft");
    expect(parsed?.recording.state).toBe("none");
    expect(parsed?.decision).toEqual({
      state: "none",
      missing: null,
      source: null,
    });
  });

  it("keeps null for a value that is not known, and reads missing fields as null", () => {
    const { party: _party, ...rest } = hearingItem();
    const parsed = parseSummaryItem({
      ...rest,
      notes: undefined,
      template: undefined,
      case_reference: undefined,
    });
    expect(parsed?.notes).toBeNull();
    expect(parsed?.template).toBeNull();
    expect(parsed?.case_reference).toBeNull();
    expect(parsed).not.toHaveProperty("party");
  });
});

// ─── the fetch ────────────────────────────────────────────────────────────────

const page = (items: SummaryItem[], total = items.length) => ({
  data: { items, total, limit: SUMMARY_PAGE_SIZE, offset: 0 },
  status: 200,
});

describe("fetchHearingSummary", () => {
  it("is one request for the whole list, and none per row", async () => {
    request.mockResolvedValueOnce(
      page([
        hearingItem({ id: "a" }),
        hearingItem({ id: "b" }),
        dictationItem(),
      ])
    );
    const result = await fetchHearingSummary();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      `/hearing-summary?limit=${SUMMARY_PAGE_SIZE}&offset=0`,
      expect.objectContaining({ method: "GET", cache: "no-store" })
    );
    expect(result).toMatchObject({ ok: true, total: 3 });
    expect(result.ok && result.items.map((i) => i.id)).toEqual([
      "a",
      "b",
      "d1",
    ]);
  });

  it("reads the next page only when there are more than a page", async () => {
    const first = Array.from({ length: SUMMARY_PAGE_SIZE }, (_, i) =>
      hearingItem({ id: `h${i}` })
    );
    request
      .mockResolvedValueOnce(page(first, SUMMARY_PAGE_SIZE + 2))
      .mockResolvedValueOnce(
        page(
          [hearingItem({ id: "x" }), hearingItem({ id: "y" })],
          SUMMARY_PAGE_SIZE + 2
        )
      );
    const result = await fetchHearingSummary();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      `/hearing-summary?limit=${SUMMARY_PAGE_SIZE}&offset=${SUMMARY_PAGE_SIZE}`,
      expect.anything()
    );
    expect(result.ok && result.items).toHaveLength(SUMMARY_PAGE_SIZE + 2);
  });

  it.each([
    404, 403,
  ])("a %i means the endpoint is not there for this user: absent", async (status) => {
    request.mockResolvedValueOnce({ error: "nope", status });
    expect(await fetchHearingSummary()).toEqual({
      ok: false,
      reason: "absent",
      status,
    });
  });

  it("any other failure is 'failed', so Phase 1 is used this time", async () => {
    request.mockResolvedValueOnce({ error: "boom", status: 500 });
    expect(await fetchHearingSummary()).toMatchObject({
      ok: false,
      reason: "failed",
    });
    request.mockResolvedValueOnce({ error: "offline" });
    expect(await fetchHearingSummary()).toMatchObject({
      ok: false,
      reason: "failed",
    });
  });

  it("an answer that is not the contract is 'failed'", async () => {
    request.mockResolvedValueOnce({ data: { hearings: [] }, status: 200 });
    expect(await fetchHearingSummary()).toMatchObject({
      ok: false,
      reason: "failed",
    });
  });
});

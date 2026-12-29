import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-549b, D29: useHearingList prefers the hearing summary API for a user
// with hearing.own and the list flag on, and falls back to the Phase 1 sources
// when the endpoint is absent (404, 403) or its first read fails.

// ─── mocks ────────────────────────────────────────────────────────────────────

let permissions = new Set<string>([
  "dictation.use",
  "recording.own",
  "hearing.own",
]);
vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (permission: string) => permissions.has(permission),
  }),
}));

vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ hasHearingRecordings: true }),
}));

let dictationEnabled = true;
let flags = new Set<string>(["redesign_hearings"]);
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => dictationEnabled,
  useHearingWorkspace: () => false,
  useRedesignFlag: (name: string) => flags.has(name),
}));

const refreshMetadata = vi.fn(async () => undefined);
let transcriptsState: {
  transcriptsMetadata: unknown[];
  isLoading: boolean;
  metadataError?: boolean;
};
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ ...transcriptsState, refreshMetadata }),
}));

const recordingFetch = vi.fn();
vi.mock("@/lib/recording/browser-fetch", () => ({
  recordingFetch: (...args: unknown[]) => recordingFetch(...args),
}));

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({
  apiClient: { request: (...args: unknown[]) => request(...args) },
}));

import { matchesSearch } from "@/lib/hearings/search-terms";
import { useHearingList } from "@/lib/hearings/use-hearing-list";
import {
  SUMMARY_PASSAGES_MAX_POLLS,
  SUMMARY_POLL_INTERVAL_MS,
} from "@/lib/hearings/use-hearing-summary";
import { formatHearingDates } from "@/lib/recording/hearing-date";

// ─── fixtures ─────────────────────────────────────────────────────────────────

const base = {
  case_reference: "PA/00001/2026",
  created_at: "2026-12-10T09:00:00Z",
  updated_at: "2026-12-10T10:00:00Z",
  last_activity_at: "2026-12-16T15:30:00Z",
  hearing_date: "2026-12-09",
  template: null,
  notes: null,
  status: "draft",
};
const recording = (over: Record<string, unknown> = {}) => ({
  state: "ready",
  days: 1,
  days_complete: 1,
  days_failed: 0,
  days_processing: 0,
  progress_percent: null,
  duration_seconds: 60,
  passages_to_check: 0,
  ...over,
});
const hearing = (id: string, over: Record<string, unknown> = {}) => ({
  ...base,
  id,
  kind: "hearing",
  recording: recording(),
  decision: { state: "none", missing: null, source: null },
  ...over,
});
const dictation = (id: string) => ({
  ...base,
  id,
  kind: "dictation",
  case_reference: `Smith ${id}`,
  hearing_date: null,
  recording: recording({
    state: "none",
    days: 0,
    days_complete: 0,
    duration_seconds: null,
    passages_to_check: null,
  }),
  decision: { state: "draft", missing: null, source: "dictation" },
  status: "drafting",
});
const answer = (items: unknown[]) => ({
  data: { items, total: items.length, limit: 100, offset: 0 },
  status: 200,
});

const meeting = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Short: Smith ${id}`,
  created_datetime: "2026-12-16T09:30:00Z",
  is_showable_in_ui: true,
  tags: [],
  ...over,
});

const phase1Hearing = (id: string) => ({
  id,
  caseReference: `PA/0000${id}/2026`,
  tribunal: "IAC",
  status: "completed",
  dayCount: 1,
  daysComplete: 1,
  daysFailed: 0,
  days: [
    {
      jobId: `job-${id}`,
      dayNumber: 1,
      hearingDate: "2026-12-01",
      audioFileName: "a.mp3",
      status: "COMPLETED",
      progressPercent: 100,
      uploadedAt: "2026-12-01T18:00:00Z",
    },
  ],
});
const phase1Ok = (hearings: unknown[]) =>
  Promise.resolve({ ok: true, status: 200, json: async () => ({ hearings }) });

beforeEach(() => {
  permissions = new Set(["dictation.use", "recording.own", "hearing.own"]);
  dictationEnabled = true;
  flags = new Set(["redesign_hearings"]);
  transcriptsState = { transcriptsMetadata: [], isLoading: false };
  request.mockReset();
  recordingFetch.mockReset();
  // The recordings list is read beside the summary (file names, job, range, error text).
  recordingFetch.mockImplementation(() => phase1Ok([]));
  refreshMetadata.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ─── the summary is preferred ─────────────────────────────────────────────────

describe("useHearingList with the hearing summary API", () => {
  it("lists the summary's rows with the full vocabulary, one summary request and one recordings list read, none per row", async () => {
    transcriptsState = {
      transcriptsMetadata: [meeting("d1")],
      isLoading: false,
    };
    request.mockResolvedValue(
      answer([
        hearing("h1", {
          recording: recording({ passages_to_check: 3 }),
          status: "review",
        }),
        hearing("h2", {
          decision: { state: "ready", missing: null, source: "decision" },
          status: "ready",
        }),
        dictation("d1"),
      ])
    );
    const { result } = renderHook(() => useHearingList());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(request).toHaveBeenCalledTimes(1);
    expect(recordingFetch).toHaveBeenCalledTimes(1);
    expect(result.current.fullVocabulary).toBe(true);
    expect(result.current.items.map((i) => [i.key, i.status])).toEqual([
      ["recording:h1", "review"],
      ["recording:h2", "ready"],
      ["dictation:d1", "drafting"],
    ]);
    expect(result.current.items[0].recording.reviewCount).toBe(3);
    expect(result.current.sources).toEqual({
      dictation: "ok",
      recording: "ok",
    });
  });

  it("does not ask for a user without hearing.own, or with the list flag off", async () => {
    permissions = new Set(["dictation.use", "recording.own"]);
    recordingFetch.mockImplementation(() => phase1Ok([phase1Hearing("1")]));
    const first = renderHook(() => useHearingList());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(request).not.toHaveBeenCalled();
    expect(first.result.current.fullVocabulary).toBe(false);
    expect(first.result.current.items.map((i) => i.key)).toEqual([
      "recording:1",
    ]);

    permissions = new Set(["dictation.use", "recording.own", "hearing.own"]);
    flags = new Set();
    const second = renderHook(() => useHearingList());
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    expect(request).not.toHaveBeenCalled();
    expect(second.result.current.fullVocabulary).toBe(false);
  });

  it("does not ask while a global consumer has it disabled (the palette, closed)", async () => {
    const { result } = renderHook(() => useHearingList({ enabled: false }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(request).not.toHaveBeenCalled();
    expect(recordingFetch).not.toHaveBeenCalled();
    expect(result.current.items).toEqual([]);
  });

  it("drops the dictation rows with dictation switched off, and says so", async () => {
    dictationEnabled = false;
    request.mockResolvedValue(answer([hearing("h1"), dictation("d1")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sources.dictation).toBe("off");
    expect(result.current.items.map((i) => i.key)).toEqual(["recording:h1"]);
  });
});

// ─── the fallback to Phase 1 ──────────────────────────────────────────────────

describe("falling back to the Phase 1 sources", () => {
  it.each([
    404, 403,
  ])("on a %i, lists the live sources and not the full vocabulary", async (status) => {
    transcriptsState = {
      transcriptsMetadata: [meeting("d1")],
      isLoading: false,
    };
    request.mockResolvedValue({ error: "nope", status });
    recordingFetch.mockImplementation(() => phase1Ok([phase1Hearing("1")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.loading).toBe(false);
    expect(result.current.fullVocabulary).toBe(false);
    expect(result.current.items.map((i) => i.key)).toEqual([
      "dictation:d1",
      "recording:1",
    ]);
    // Phase 1 statuses: a dictation with no Done tag is a Draft.
    expect(result.current.items[0].status).toBe("draft");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("on a server error on the first read, uses the live sources too", async () => {
    request.mockResolvedValue({ error: "boom", status: 500 });
    recordingFetch.mockImplementation(() => phase1Ok([phase1Hearing("1")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() =>
      expect(result.current.items.map((i) => i.key)).toEqual(["recording:1"])
    );
    expect(result.current.fullVocabulary).toBe(false);
  });

  it("starts the recordings list beside the summary, and never marks a source failed for it", async () => {
    let finish: (value: unknown) => void = () => undefined;
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const { result } = renderHook(() => useHearingList());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.loading).toBe(true);
    expect(recordingFetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(answer([hearing("h1")]));
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    // One list read, not one per row.
    expect(recordingFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the summary's rows when the recordings list fails", async () => {
    request.mockResolvedValue(answer([hearing("h1")]));
    recordingFetch.mockImplementation(() =>
      Promise.resolve({ ok: false, status: 500, json: async () => ({}) })
    );
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() => expect(recordingFetch).toHaveBeenCalled());
    expect(result.current.items.map((i) => i.key)).toEqual(["recording:h1"]);
    expect(result.current.sources).toEqual({
      dictation: "ok",
      recording: "ok",
    });
  });

  it("finds a hearing by an audio file name in summary mode, and shows the first-to-last range and the job", async () => {
    request.mockResolvedValue(
      answer([
        hearing("h1", {
          recording: recording({
            state: "processing",
            days: 2,
            days_complete: 1,
            days_processing: 1,
            progress_percent: 40,
          }),
          status: "transcribing",
        }),
        hearing("h2", { case_reference: "PA/00002/2026" }),
      ])
    );
    const day = (n: number, date: string, over = {}) => ({
      jobId: `job-1-${n}`,
      dayNumber: n,
      hearingDate: date,
      audioFileName: `day${n}-morning.mp3`,
      status: n === 1 ? "COMPLETED" : "PROCESSING",
      progressPercent: 40,
      uploadedAt: "2026-12-01T18:00:00Z",
      audioDurationSeconds: 3600,
      ...over,
    });
    recordingFetch.mockImplementation(() =>
      phase1Ok([
        {
          id: "h1",
          caseReference: "PA/00001/2026",
          tribunal: "IAC",
          status: "processing",
          dayCount: 2,
          daysComplete: 1,
          daysFailed: 0,
          days: [day(1, "2026-12-01"), day(2, "2026-12-03")],
        },
      ])
    );
    const { result } = renderHook(() => useHearingList());
    await waitFor(() =>
      expect(result.current.items[0].audioFileNames).toEqual([
        "day1-morning.mp3",
        "day2-morning.mp3",
      ])
    );
    const [first, second] = result.current.items;
    // The search matches the file name (P-2), through the same terms the list searches.
    const now = new Date("2026-12-19T10:00:00Z");
    expect(matchesSearch(first, "day2-morning.mp3", now)).toBe(true);
    expect(matchesSearch(second, "day2-morning.mp3", now)).toBe(false);
    expect(first.dateLabel).toBe(
      formatHearingDates("2026-12-01", "2026-12-03", "short")
    );
    expect(first.date).toBe("2026-12-03");
    expect(first.recording.progress).toBe(40);
    expect(first.recording.job?.audioDurationSeconds).toBe(3600);
    // A hearing the recordings list does not know keeps the summary's own facts.
    expect(second.audioFileNames).toBeUndefined();
    expect(second.recording.job).toBeUndefined();
  });

  it("is loading from the first render when the summary is asked for only after mount", async () => {
    permissions = new Set(["dictation.use", "recording.own"]);
    request.mockResolvedValue(answer([hearing("h1")]));
    const seen: boolean[] = [];
    const { result, rerender } = renderHook(() => {
      const list = useHearingList();
      seen.push(list.loading);
      return list;
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    // Access arrives late: hearing.own.
    seen.length = 0;
    permissions = new Set(["dictation.use", "recording.own", "hearing.own"]);
    rerender();
    expect(seen[0]).toBe(true);
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(result.current.fullVocabulary).toBe(true);
  });

  it("drops a slow older read that answers after a newer one", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
    );
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(resolvers).toHaveLength(1));
    await act(async () => {
      resolvers[0](answer([hearing("h1")]));
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    // Two reads in flight: the second (newer) answers first, then the first (older).
    let older: Promise<void> = Promise.resolve();
    let newer: Promise<void> = Promise.resolve();
    act(() => {
      older = result.current.refresh();
      newer = result.current.refresh();
    });
    await waitFor(() => expect(resolvers).toHaveLength(3));
    await act(async () => {
      resolvers[2](answer([hearing("h1"), hearing("h2")]));
      await newer;
    });
    expect(result.current.items).toHaveLength(2);
    await act(async () => {
      resolvers[1](answer([hearing("h1")]));
      await older;
    });
    expect(result.current.items).toHaveLength(2);
  });

  it("stays loading across the switch to the fallback, never showing an empty list first", async () => {
    request.mockResolvedValue({ error: "nope", status: 404 });
    let finish: (value: unknown) => void = () => undefined;
    recordingFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const seen: boolean[] = [];
    const { result } = renderHook(() => {
      const list = useHearingList();
      seen.push(list.loading);
      return list;
    });
    await waitFor(() => expect(recordingFetch).toHaveBeenCalled());
    expect(result.current.loading).toBe(true);
    // Never "loaded" before the live recordings answered.
    expect(seen.lastIndexOf(false)).toBe(-1);
    await act(async () => {
      finish({ ok: true, status: 200, json: async () => ({ hearings: [] }) });
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
});

// ─── polling and refreshing ───────────────────────────────────────────────────

describe("keeping the summary fresh", () => {
  it("reads again every 5 seconds only while a hearing is being transcribed", async () => {
    vi.useFakeTimers();
    const processing = hearing("h1", {
      recording: recording({
        state: "processing",
        days_complete: 0,
        days_processing: 1,
        progress_percent: 20,
      }),
      status: "transcribing",
    });
    request
      .mockResolvedValueOnce(answer([processing]))
      .mockResolvedValueOnce(answer([processing]))
      .mockResolvedValue(answer([hearing("h1")]));
    const { result } = renderHook(() => useHearingList());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current.items[0].status).toBe("transcribing");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS);
    });
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS);
    });
    expect(request).toHaveBeenCalledTimes(3);
    expect(result.current.items[0].status).toBe("draft");

    // Nothing is in flight now: no more calls.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS * 6);
    });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("reads again while a ready transcript has no passage count, says it is being checked, and stops once the count is there", async () => {
    vi.useFakeTimers();
    const pending = hearing("h1", {
      recording: recording({ passages_to_check: null }),
    });
    request
      .mockResolvedValueOnce(answer([pending]))
      .mockResolvedValueOnce(answer([pending]))
      .mockResolvedValue(
        answer([
          hearing("h1", {
            recording: recording({ passages_to_check: 2 }),
            status: "review",
          }),
        ])
      );
    const { result } = renderHook(() => useHearingList());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current.items[0].recording.passagesPending).toBe(true);
    expect(result.current.items[0].recording.reviewCount).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS);
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(result.current.items[0].recording.passagesPending).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS);
    });
    expect(request).toHaveBeenCalledTimes(3);
    expect(result.current.items[0].recording.reviewCount).toBe(2);
    expect(result.current.items[0].recording.passagesPending).toBeUndefined();
    expect(result.current.items[0].status).toBe("review");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS * 6);
    });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("gives up after a bounded number of reads when the count never comes, and keeps saying it is being checked", async () => {
    vi.useFakeTimers();
    request.mockResolvedValue(
      answer([
        hearing("h1", { recording: recording({ passages_to_check: null }) }),
      ])
    );
    const { result } = renderHook(() => useHearingList());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // One tick at a time, so each read is rendered before the next tick looks at it.
    for (let tick = 0; tick < SUMMARY_PASSAGES_MAX_POLLS + 10; tick += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS);
      });
    }
    // The first read, then at most the budget.
    expect(request).toHaveBeenCalledTimes(1 + SUMMARY_PASSAGES_MAX_POLLS);
    expect(result.current.items[0].recording.passagesPending).toBe(true);
  });

  it("does not poll for a dictation, whose count is null for good, or for a ready transcript with a count of 0", async () => {
    vi.useFakeTimers();
    request.mockResolvedValue(answer([dictation("d1"), hearing("h1")]));
    renderHook(() => useHearingList());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS * 4);
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("does not poll at all when nothing is in flight", async () => {
    vi.useFakeTimers();
    request.mockResolvedValue(answer([hearing("h1")]));
    renderHook(() => useHearingList());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SUMMARY_POLL_INTERVAL_MS * 4);
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("keeps the earlier rows when a later read fails, says the source failed, and recovers", async () => {
    request.mockResolvedValueOnce(answer([hearing("h1")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));

    request.mockResolvedValueOnce({ error: "boom", status: 500 });
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.items.map((i) => i.key)).toEqual(["recording:h1"]);
    // One source only: the dictation list is the provider's and is fine.
    expect(result.current.sources).toEqual({
      dictation: "ok",
      recording: "error",
    });
    expect(result.current.fullVocabulary).toBe(true);

    request.mockResolvedValueOnce(answer([hearing("h1"), hearing("h2")]));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.sources.recording).toBe("ok");
    expect(result.current.items).toHaveLength(2);
  });

  it("refresh reads the summary, the dictations and the recordings list once each", async () => {
    request.mockResolvedValue(answer([hearing("h1")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() => expect(recordingFetch).toHaveBeenCalledTimes(1));
    request.mockClear();
    recordingFetch.mockClear();
    await act(async () => {
      await result.current.refresh();
    });
    expect(refreshMetadata).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(recordingFetch).toHaveBeenCalledTimes(1);
  });

  it("reads the summary again when a dictation is marked issued, deleted or added, not on every provider poll", async () => {
    transcriptsState = {
      transcriptsMetadata: [meeting("d1")],
      isLoading: false,
    };
    request.mockResolvedValue(answer([dictation("d1")]));
    const { result, rerender } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(request).toHaveBeenCalledTimes(1);

    // The provider polls: a new array with the same content. Nothing to do.
    transcriptsState = {
      transcriptsMetadata: [meeting("d1")],
      isLoading: false,
    };
    rerender();
    await act(async () => {
      await Promise.resolve();
    });
    expect(request).toHaveBeenCalledTimes(1);

    // Marked issued: the live row now has the Done tag, and the status follows at once.
    transcriptsState = {
      transcriptsMetadata: [meeting("d1", { tags: ["Done"] })],
      isLoading: false,
    };
    rerender();
    expect(result.current.items[0].status).toBe("issued");
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  });
});

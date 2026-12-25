import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ─── mocks ────────────────────────────────────────────────────────────────────

let permissions = new Set<string>(["dictation.use", "recording.own"]);
vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (permission: string) => permissions.has(permission),
  }),
}));

let hasHearingRecordings = true;
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    hasHearingRecordings,
    wording: (key: string) => (key === "records.column_title" ? "Title" : key),
  }),
}));

let dictationEnabled = true;
let workspaceOn = false;
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => dictationEnabled,
  useHearingWorkspace: () => workspaceOn,
  // The summary API is off in these tests (the flag is off): they are the Phase 1 sources.
  useRedesignFlag: () => false,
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

import { useHearingIndex } from "@/lib/hearings/use-hearing-index";
import { useHearingList } from "@/lib/hearings/use-hearing-list";
import {
  RECORDING_POLL_INTERVAL_MS,
  useRecordingHearings,
} from "@/lib/hearings/use-recording-hearings";

// ─── fixtures ─────────────────────────────────────────────────────────────────

const meeting = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Dictation ${id}`,
  created_datetime: "2026-12-17T09:30:00Z",
  is_showable_in_ui: true,
  tags: [],
  ...over,
});

const hearing = (
  id: string,
  status: string,
  over: Record<string, unknown> = {}
) => ({
  id,
  caseReference: `PA/0000${id}/2026`,
  tribunal: "IAC",
  status: "completed",
  dayCount: 1,
  daysComplete: status === "COMPLETED" ? 1 : 0,
  daysFailed: 0,
  days: [
    {
      jobId: `job-${id}`,
      dayNumber: 1,
      hearingDate: "2026-12-01",
      audioFileName: "a.mp3",
      status,
      progressPercent: 30,
      uploadedAt: "2026-12-01T18:00:00Z",
    },
  ],
  ...over,
});

const ok = (hearings: unknown[]) =>
  Promise.resolve({ ok: true, status: 200, json: async () => ({ hearings }) });

beforeEach(() => {
  permissions = new Set(["dictation.use", "recording.own"]);
  hasHearingRecordings = true;
  dictationEnabled = true;
  workspaceOn = false;
  transcriptsState = { transcriptsMetadata: [meeting("d1")], isLoading: false };
  recordingFetch.mockReset();
  refreshMetadata.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ─── useHearingList ───────────────────────────────────────────────────────────

describe("useHearingList", () => {
  it("returns a dictation row and a recording row, never merged", async () => {
    recordingFetch.mockImplementation(() =>
      ok([hearing("1", "COMPLETED", { caseReference: "Dictation d1" })])
    );
    const { result } = renderHook(() => useHearingList());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((item) => item.key)).toEqual([
      "dictation:d1",
      "recording:1",
    ]);
    expect(result.current.sources).toEqual({
      dictation: "ok",
      recording: "ok",
    });
    expect(recordingFetch).toHaveBeenCalledWith(
      "/api/hearings",
      expect.objectContaining({ cache: "no-store" })
    );
  });

  it("opens a recording row at the old page with hearing_workspace off, and at the workspace with it on", async () => {
    recordingFetch.mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    const { result, rerender } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    const open = () =>
      result.current.items.find((item) => item.key === "recording:1")?.open;
    expect(open()).toEqual({ kind: "href", href: "/recording/jobs/1" });
    workspaceOn = true;
    rerender();
    expect(open()).toEqual({ kind: "href", href: "/hearing/1/transcript" });
  });

  it("drops a hearing with no days, as the live page does", async () => {
    recordingFetch.mockImplementation(() =>
      ok([hearing("1", "COMPLETED", { days: [] }), hearing("2", "COMPLETED")])
    );
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(
      result.current.items
        .filter((i) => i.source === "recording")
        .map((i) => i.id)
    ).toEqual(["2"]);
  });

  it("with dictation off, lists recordings and says dictation is off", async () => {
    dictationEnabled = false;
    recordingFetch.mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sources).toEqual({
      dictation: "off",
      recording: "ok",
    });
    expect(result.current.items.map((i) => i.source)).toEqual(["recording"]);
  });

  it("with no recordings in the jurisdiction, lists dictations and never calls the API", async () => {
    hasHearingRecordings = false;
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sources).toEqual({
      dictation: "ok",
      recording: "off",
    });
    expect(result.current.items.map((i) => i.source)).toEqual(["dictation"]);
    expect(recordingFetch).not.toHaveBeenCalled();
  });

  it("a role without recording.own is 'unused' and nothing is fetched", async () => {
    permissions = new Set(["dictation.use"]);
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sources.recording).toBe("unused");
    expect(recordingFetch).not.toHaveBeenCalled();
  });

  it("a role without dictation.use lists recordings only", async () => {
    permissions = new Set(["recording.own"]);
    recordingFetch.mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sources.dictation).toBe("unused");
    expect(result.current.items.map((i) => i.source)).toEqual(["recording"]);
  });

  it("an error in the recording fetch leaves the dictations visible", async () => {
    recordingFetch.mockImplementation(() =>
      Promise.resolve({ ok: false, status: 500, json: async () => ({}) })
    );
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.sources.recording).toBe("error"));
    expect(result.current.loading).toBe(false);
    expect(result.current.sources.dictation).toBe("ok");
    expect(result.current.items.map((i) => i.key)).toEqual(["dictation:d1"]);
  });

  it("a failed dictation load is reported, and the recordings still list", async () => {
    transcriptsState = {
      transcriptsMetadata: [],
      isLoading: false,
      metadataError: true,
    };
    recordingFetch.mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sources).toEqual({
      dictation: "error",
      recording: "ok",
    });
    expect(result.current.items.map((i) => i.key)).toEqual(["recording:1"]);
  });

  it("a network failure is an error too, not a throw", async () => {
    recordingFetch.mockImplementation(() =>
      Promise.reject(new Error("offline"))
    );
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.sources.recording).toBe("error"));
    expect(result.current.items).toHaveLength(1);
  });

  it("waits for the transcripts provider while dictation is in use", async () => {
    transcriptsState = { transcriptsMetadata: [], isLoading: true };
    recordingFetch.mockImplementation(() => ok([]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(recordingFetch).toHaveBeenCalled());
    expect(result.current.loading).toBe(true);
  });

  it("ignores dictations that are not showable", async () => {
    transcriptsState = {
      transcriptsMetadata: [
        meeting("d1"),
        meeting("d2", { is_showable_in_ui: false }),
      ],
      isLoading: false,
    };
    recordingFetch.mockImplementation(() => ok([]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((i) => i.id)).toEqual(["d1"]);
  });

  it("refresh loads both sources again", async () => {
    recordingFetch.mockImplementation(() => ok([]));
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    recordingFetch.mockClear();
    await act(async () => {
      await result.current.refresh();
    });
    expect(refreshMetadata).toHaveBeenCalledTimes(1);
    expect(recordingFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the earlier rows when a later load fails, and recovers", async () => {
    recordingFetch.mockImplementationOnce(() =>
      ok([hearing("1", "COMPLETED")])
    );
    const { result } = renderHook(() => useHearingList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    recordingFetch.mockImplementationOnce(() =>
      Promise.reject(new Error("offline"))
    );
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.sources.recording).toBe("error");
    expect(result.current.items.map((i) => i.key)).toContain("recording:1");
    recordingFetch.mockImplementationOnce(() =>
      ok([hearing("1", "COMPLETED")])
    );
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.sources.recording).toBe("ok");
  });
});

// ─── polling ──────────────────────────────────────────────────────────────────

describe("polling the recordings", () => {
  it("polls every 5 seconds while a row is in flight, and stops once none is", async () => {
    vi.useFakeTimers();
    recordingFetch
      .mockImplementationOnce(() => ok([hearing("1", "PROCESSING")]))
      .mockImplementationOnce(() => ok([hearing("1", "PROCESSING")]))
      .mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    const { result } = renderHook(() => useRecordingHearings());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(recordingFetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS);
    });
    expect(recordingFetch).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS);
    });
    expect(recordingFetch).toHaveBeenCalledTimes(3);
    expect(result.current.hearings[0].row.status).toBe("COMPLETED");

    // Nothing is in flight now: no more calls, however long we wait.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS * 6);
    });
    expect(recordingFetch).toHaveBeenCalledTimes(3);
  });

  it("does not poll at all when nothing was ever in flight", async () => {
    vi.useFakeTimers();
    recordingFetch.mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    renderHook(() => useRecordingHearings());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS * 4);
    });
    expect(recordingFetch).toHaveBeenCalledTimes(1);
  });

  it("polls while the only row is still pending", async () => {
    vi.useFakeTimers();
    recordingFetch.mockImplementation(() => ok([hearing("1", "PENDING")]));
    renderHook(() => useRecordingHearings());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    for (const expected of [2, 3]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS);
      });
      expect(recordingFetch).toHaveBeenCalledTimes(expected);
    }
  });

  it("does not poll while the only row has failed", async () => {
    vi.useFakeTimers();
    recordingFetch.mockImplementation(() => ok([hearing("1", "FAILED")]));
    renderHook(() => useRecordingHearings());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS * 4);
    });
    expect(recordingFetch).toHaveBeenCalledTimes(1);
  });

  it("fetches nothing, and clears its rows, while not enabled", async () => {
    vi.useFakeTimers();
    recordingFetch.mockImplementation(() => ok([hearing("1", "PROCESSING")]));
    const { result, rerender } = renderHook(
      ({ enabled }) => useRecordingHearings(enabled),
      { initialProps: { enabled: false } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS * 3);
    });
    expect(recordingFetch).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);

    rerender({ enabled: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(recordingFetch).toHaveBeenCalledTimes(1);
    expect(result.current.hearings).toHaveLength(1);

    rerender({ enabled: false });
    expect(result.current.hearings).toEqual([]);
    recordingFetch.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_POLL_INTERVAL_MS * 3);
    });
    expect(recordingFetch).not.toHaveBeenCalled();
  });

  it("ignores a load that finishes after the hook was disabled", async () => {
    let finish: (value: unknown) => void = () => undefined;
    recordingFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const { result, rerender } = renderHook(
      ({ enabled }) => useRecordingHearings(enabled),
      { initialProps: { enabled: true } }
    );
    rerender({ enabled: false });
    await act(async () => {
      finish({
        ok: true,
        status: 200,
        json: async () => ({ hearings: [hearing("1", "COMPLETED")] }),
      });
    });
    expect(result.current.hearings).toEqual([]);
  });
});

// ─── palette feed ─────────────────────────────────────────────────────────────

describe("useHearingIndex", () => {
  it("gives a recording the workspace's address with hearing_workspace on", async () => {
    workspaceOn = true;
    recordingFetch.mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    const { result } = renderHook(() => useHearingIndex(true));
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(
      result.current.items.find((item) => item.id === "recording:1")?.href
    ).toBe("/hearing/1/transcript");
  });

  it("fetches only while enabled (the palette is open)", async () => {
    recordingFetch.mockImplementation(() => ok([hearing("1", "COMPLETED")]));
    const { result, rerender } = renderHook(
      ({ open }) => useHearingIndex(open),
      { initialProps: { open: false } }
    );
    expect(recordingFetch).not.toHaveBeenCalled();
    rerender({ open: true });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(recordingFetch).toHaveBeenCalledTimes(1);
  });

  it("gives the same statuses and hrefs as the list, with unique ids", async () => {
    transcriptsState = {
      transcriptsMetadata: [meeting("1", { tags: ["Bail", "Done"] })],
      isLoading: false,
    };
    recordingFetch.mockImplementation(() => ok([hearing("1", "FAILED")]));
    const { result } = renderHook(() => useHearingIndex(true));
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items).toEqual([
      {
        id: "dictation:1",
        reference: "Dictation 1",
        title: null,
        type: "Bail",
        status: "issued",
        href: "/hearings?type=dictation",
      },
      {
        id: "recording:1",
        reference: "PA/00001/2026",
        title: null,
        type: "",
        status: "attention",
        href: "/recording/jobs/1",
      },
    ]);
  });
});

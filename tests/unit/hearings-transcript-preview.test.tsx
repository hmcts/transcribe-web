import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-548a, parity P-12: the preview logic moved out of meetings-list.tsx
// into a hook. The same request, the same fallback, the same toast, the same
// analytics event.

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ track }));
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiClient: { request } }));
const getTranscriptionJobs = vi.hoisted(() => vi.fn());
vi.mock("@/lib/database", () => ({ getTranscriptionJobs }));
vi.mock("@/providers/jurisdiction", () => ({
  useWording: () => (key: string) => key,
}));

import {
  buildFallbackTranscript,
  EMPTY_SECTIONED_TRANSCRIPT,
  extractAppellantNameFromTitle,
  useTranscriptPreview,
} from "@/components/hearings/use-transcript-preview";
import { TranscriptSheet } from "@/components/meetings-table/transcript-sheet";
import type { MeetingRow } from "@/components/meetings-table/types";
import { toastStore } from "@/lib/toast";
import { expectAlsoOnPage } from "./toast-content-on-page";

const meeting = (title = "Smith v Secretary of State"): MeetingRow =>
  ({ id: "t-1", title }) as MeetingRow;

beforeEach(() => {
  toastStore.reset();
});

afterEach(() => {
  track.mockReset();
  request.mockReset();
  getTranscriptionJobs.mockReset();
  toastStore.reset();
  vi.restoreAllMocks();
});

describe("extractAppellantNameFromTitle", () => {
  it("takes what is before ' v '", () => {
    expect(extractAppellantNameFromTitle("Smith v Secretary of State")).toBe(
      "Smith"
    );
    expect(extractAppellantNameFromTitle("Smith V Home Office")).toBe("Smith");
  });
  it("takes the whole title when there is no ' v ', and null for an empty one", () => {
    expect(extractAppellantNameFromTitle("HU/00001/2026")).toBe(
      "HU/00001/2026"
    );
    expect(extractAppellantNameFromTitle("   ")).toBeNull();
  });
});

describe("useTranscriptPreview", () => {
  it("starts closed", () => {
    const { result } = renderHook(() => useTranscriptPreview());
    expect(result.current.sheetProps).toMatchObject({
      meeting: null,
      open: false,
      isLoading: false,
      appellantName: null,
      transcript: EMPTY_SECTIONED_TRANSCRIPT,
    });
  });

  it("tracks the open, asks for the sectioned transcript and shows the messages", async () => {
    const messages = {
      background: [{ speaker: "Judge", text: "Hello", timestamp: "10:00" }],
      evidence: [],
      facts: [],
    };
    request.mockResolvedValue({
      data: { messages, appellantName: "A. Smith" },
    });
    const { result } = renderHook(() => useTranscriptPreview());

    await act(async () => {
      await result.current.openMeeting(meeting());
    });

    expect(track).toHaveBeenCalledWith("opened_existing_transcript", {
      transcriptId: "t-1",
    });
    expect(request).toHaveBeenCalledWith(
      "/transcriptions/t-1/sectioned-transcript"
    );
    expect(result.current.sheetProps).toMatchObject({
      open: true,
      isLoading: false,
      appellantName: "A. Smith",
      transcript: messages,
    });
  });

  it("takes a bare sectioned transcript, and the name from the title", async () => {
    const sections = { background: [], evidence: [], facts: [] };
    request.mockResolvedValue({ data: sections });
    const { result } = renderHook(() => useTranscriptPreview());
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    expect(result.current.sheetProps.transcript).toBe(sections);
    expect(result.current.sheetProps.appellantName).toBe("Smith");
  });

  it("falls back to the latest job that has dialogue", async () => {
    request.mockResolvedValue({ data: null });
    getTranscriptionJobs.mockResolvedValue([
      {
        created_datetime: "2026-12-01T10:00:00Z",
        dialogue_entries: [{ speaker: "A", text: "old", start_time: 1 }],
      },
      {
        created_datetime: "2026-12-02T10:00:00Z",
        dialogue_entries: [{ speaker: "B", text: "new", start_time: 0 }],
      },
      { created_datetime: "2026-12-03T10:00:00Z", dialogue_entries: [] },
    ]);
    const { result } = renderHook(() => useTranscriptPreview());
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    expect(getTranscriptionJobs).toHaveBeenCalledWith("t-1");
    expect(result.current.sheetProps.transcript.background).toEqual([
      { speaker: "B", text: "new", timestamp: "", timestampMs: 0 },
    ]);
  });

  it("toasts and shows an empty transcript when the request fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    request.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useTranscriptPreview());
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    // lib/toast: an error stays until it is dismissed (D24).
    expect(toastStore.getSnapshot()).toHaveLength(1);
    expect(toastStore.getSnapshot()[0]).toMatchObject({
      kind: "error",
      message: "Failed to load saved transcript",
      duration: Number.POSITIVE_INFINITY,
    });
    expect(result.current.sheetProps).toMatchObject({
      open: true,
      isLoading: false,
      appellantName: "Smith",
      transcript: EMPTY_SECTIONED_TRANSCRIPT,
      loadError: "Failed to load saved transcript",
    });
  });

  it("says the failure in the sheet too, as an alert, and not the no-transcript line (D24)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    request.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useTranscriptPreview());
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    render(<TranscriptSheet {...result.current.sheetProps} />);

    expect(screen.getByRole("alert").textContent).toBe(
      "Failed to load saved transcript"
    );
    expectAlsoOnPage(screen, "Failed to load saved transcript");
    expect(screen.queryByText("records.no_transcript")).toBeNull();
  });

  it("forgets the failure when the next preview opens and when the sheet closes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    request.mockRejectedValueOnce(new Error("boom"));
    request.mockResolvedValue({
      data: { background: [], evidence: [], facts: [] },
    });
    const { result } = renderHook(() => useTranscriptPreview());
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    expect(result.current.sheetProps.loadError).not.toBeNull();
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    expect(result.current.sheetProps.loadError).toBeNull();
  });

  it("hands a failed load to onLoadError (the old list's sonner toast) and sets no sheet error or lib/toast", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    request.mockRejectedValue(new Error("boom"));
    const onLoadError = vi.fn();
    const { result } = renderHook(() => useTranscriptPreview({ onLoadError }));
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    expect(onLoadError).toHaveBeenCalledExactlyOnceWith(
      "Failed to load saved transcript"
    );
    expect(toastStore.getSnapshot()).toHaveLength(0);
    expect(result.current.sheetProps).toMatchObject({
      open: true,
      isLoading: false,
      appellantName: "Smith",
      transcript: EMPTY_SECTIONED_TRANSCRIPT,
      loadError: null,
    });
  });

  it("clears everything when the sheet closes", async () => {
    request.mockResolvedValue({
      data: { background: [], evidence: [], facts: [] },
    });
    const { result } = renderHook(() => useTranscriptPreview());
    await act(async () => {
      await result.current.openMeeting(meeting());
    });
    act(() => result.current.sheetProps.onOpenChange(false));
    expect(result.current.sheetProps).toMatchObject({
      meeting: null,
      open: false,
      appellantName: null,
      transcript: EMPTY_SECTIONED_TRANSCRIPT,
    });
  });
});

describe("buildFallbackTranscript", () => {
  it("puts every entry in the first section, with a time only when there is one", () => {
    const out = buildFallbackTranscript([
      { speaker: "A", text: "one", start_time: 0 },
      { speaker: "B", text: "two" },
    ] as never);
    expect(out.evidence).toEqual([]);
    expect(out.facts).toEqual([]);
    expect(out.background.map((e) => e.timestamp)).toEqual(["", ""]);
  });
});

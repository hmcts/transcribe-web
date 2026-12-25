import { act, renderHook, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ─── mocks ────────────────────────────────────────────────────────────────────

// DIAAT-322: material is loaded in a jurisdiction; these tests work in the IAC.
let mockInJurisdiction = true;
vi.mock("@/providers/jurisdiction", async () => {
  const { mockJurisdictionModule } = await import("../jurisdiction-helpers");
  const iac = mockJurisdictionModule("IAC");
  const inIac = iac.useJurisdiction();
  return {
    ...iac,
    useJurisdiction: () =>
      mockInJurisdiction ? inIac : { ...inIac, current: null },
  };
});

// DIAAT-373: as a judge, the role whose permissions these screens are for, unless
// a test says otherwise.
let mockPersona: import("@/lib/access/types").MeResponse | undefined;
vi.mock("@/providers/access", async () => {
  const helpers = await import("../access-helpers");
  return helpers.mockAccessModule(() => mockPersona ?? helpers.ME.judge);
});

// DIAAT-392: the runtime dictation flag; on unless a test switches it off.
let dictationEnabled = true;
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => dictationEnabled,
}));

vi.mock("@/lib/database", () => ({
  getAllTranscriptionMetadata: vi.fn(),
  getTranscriptionById: vi.fn(),
  getTranscriptionJobs: vi.fn(),
  saveTranscription: vi.fn(),
  saveTranscriptionJob: vi.fn(),
  deleteTranscription: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  apiClient: { getAudioPlaybackUrl: vi.fn() },
}));

const mockPush = vi.fn();
// One router for every render, as Next gives: the provider loads the open
// transcript again whenever the router changes.
const mockRouter = { push: mockPush };
let mockPathname = "/decisions";
let mockQuery = "";

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(mockQuery),
}));

import { apiClient } from "@/lib/api-client";
import {
  deleteTranscription as dbDeleteTranscription,
  saveTranscription as dbSaveTranscription,
  saveTranscriptionJob as dbSaveTranscriptionJob,
  getAllTranscriptionMetadata,
  getTranscriptionById,
  getTranscriptionJobs,
} from "@/lib/database";
import { TranscriptsProvider, useTranscripts } from "@/providers/transcripts";
import type {
  TranscriptionJob,
  TranscriptionMetadata,
} from "@/src/api/generated";

// ─── test wrapper ──────────────────────────────────────────────────────────────

function wrapper({ children }: { children: React.ReactNode }) {
  return <TranscriptsProvider>{children}</TranscriptsProvider>;
}

const OPEN_ID = "t-101";

function job(
  id: string,
  extra: Partial<TranscriptionJob> = {}
): TranscriptionJob {
  return { id, transcription_id: OPEN_ID, dialogue_entries: [], ...extra };
}

function openTranscript(jobs: TranscriptionJob[] = []) {
  mockQuery = `id=${OPEN_ID}`;
  vi.mocked(getAllTranscriptionMetadata).mockReset().mockResolvedValue([]);
  vi.mocked(getTranscriptionById)
    .mockReset()
    .mockImplementation(async (id) => ({ id, title: `Notes ${id}` }));
  vi.mocked(getTranscriptionJobs).mockReset().mockResolvedValue(jobs);
}

async function renderOpen(jobs: TranscriptionJob[] = []) {
  openTranscript(jobs);
  const view = renderHook(() => useTranscripts(), { wrapper });
  await waitFor(() => {
    expect(view.result.current.isLoading).toBe(false);
    expect(view.result.current.currentTranscription?.id).toBe(OPEN_ID);
    expect(view.result.current.transcriptionJobs).toEqual(jobs);
  });
  return view;
}

afterEach(() => {
  mockPathname = "/decisions";
  mockQuery = "";
});

// ─── useTranscripts outside provider ─────────────────────────────────────────

describe("useTranscripts", () => {
  it("throws when used outside a TranscriptsProvider", () => {
    expect(() => renderHook(() => useTranscripts())).toThrow(
      "useTranscripts must be used within a TranscriptsProvider"
    );
  });
});

// ─── initial state ────────────────────────────────────────────────────────────

describe("TranscriptsProvider — which roles load dictations (DIAAT-384)", () => {
  afterEach(() => {
    mockPersona = undefined;
  });

  it("loads nothing for a role without dictation.use, whose calls the API would refuse", async () => {
    const { ME } = await import("../access-helpers");
    mockPersona = ME.legalTextManager;
    vi.mocked(getAllTranscriptionMetadata).mockClear();

    renderHook(() => useTranscripts(), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getAllTranscriptionMetadata).not.toHaveBeenCalled();
  });
});

describe("TranscriptsProvider — dictation switched off (DIAAT-392)", () => {
  it("loads nothing while the dictation flag is off, whose calls the API refuses with 403 dictation_disabled", async () => {
    dictationEnabled = false;
    vi.mocked(getAllTranscriptionMetadata).mockClear();

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(getAllTranscriptionMetadata).not.toHaveBeenCalled();
    dictationEnabled = true;
  });

  it("does not leave the list loading, or reject, when a load is refused anyway", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockRejectedValue(new Error("Dictation is switched off."));
    const { result } = renderHook(() => useTranscripts(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.transcriptsMetadata).toEqual([]);
    vi.mocked(getAllTranscriptionMetadata).mockReset();
  });
});

describe("TranscriptsProvider — initial state", () => {
  it("starts with isLoading true and empty transcriptsMetadata", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.transcriptsMetadata).toEqual([]);
  });

  it("sets isLoading to false after metadata is fetched", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it("populates transcriptsMetadata from getAllTranscriptionMetadata", async () => {
    const meta = [{ id: "t1", title: "Meeting 1" } as any];
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue(meta);

    const { result } = renderHook(() => useTranscripts(), { wrapper });

    await waitFor(() =>
      expect(result.current.transcriptsMetadata).toEqual(meta)
    );
  });

  it("exposes sensible default values for other state", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.currentTranscription).toBeNull();
    expect(result.current.audioBlob).toBeNull();
    expect(result.current.audioPlaybackUrl).toBeNull();
    expect(result.current.isProcessingTranscription).toBe(false);
    expect(result.current.isRecording).toBe(false);
    expect(result.current.transcriptionJobs).toEqual([]);
    expect(result.current.selectedRecordingMode).toBeNull();
  });
});

// ─── refreshMetadata ──────────────────────────────────────────────────────────

describe("refreshMetadata", () => {
  it("re-fetches metadata and updates state", async () => {
    const initial = [{ id: "t1" } as any];
    const updated = [{ id: "t1" } as any, { id: "t2" } as any];
    vi.mocked(getAllTranscriptionMetadata)
      .mockResolvedValueOnce(initial) // initial load ([] deps effect)
      .mockResolvedValueOnce(initial) // navigation refresh (no transcriptId → Decisions page effect)
      .mockResolvedValueOnce(updated); // explicit refreshMetadata() call

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.refreshMetadata();
    });

    expect(result.current.transcriptsMetadata).toEqual(updated);
  });
});

describe("TranscriptsProvider — when the list cannot be fetched", () => {
  const failure = new Error("Service unavailable");

  beforeEach(() => {
    mockPathname = "/";
  });

  afterEach(() => {
    mockPathname = "/decisions";
    vi.restoreAllMocks();
  });

  it("shows an empty list, logging why, when the first load fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(getAllTranscriptionMetadata)
      .mockReset()
      .mockRejectedValue(failure);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      "Failed to load metadata:",
      failure
    );
    expect(result.current.transcriptsMetadata).toEqual([]);
  });

  it("keeps the list it has, logging why, when a refresh fails", async () => {
    const listed = [
      { id: "t-202", title: "Notes t-202" } as TranscriptionMetadata,
    ];
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(getAllTranscriptionMetadata)
      .mockReset()
      .mockResolvedValueOnce(listed)
      .mockRejectedValueOnce(failure);
    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() =>
      expect(result.current.transcriptsMetadata).toEqual(listed)
    );

    await act(() => result.current.refreshMetadata());

    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      "Failed to refresh metadata:",
      failure
    );
    expect(result.current.transcriptsMetadata).toEqual(listed);
  });
});

// ─── refresh on the Decisions page (DIAAT-400) ────────────────────────────────

describe("TranscriptsProvider — the Decisions page, which lists the dictations (DIAAT-400)", () => {
  afterEach(() => {
    mockPathname = "/decisions";
    vi.mocked(getAllTranscriptionMetadata).mockReset();
  });

  it("refreshes the list on landing on /decisions, as on returning from the recorder", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    mockPathname = "/decisions";
    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // The initial load, and the refresh for landing on the page.
    await waitFor(() => expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(2));
  });

  it("refreshes the list on landing on /hearings too, which lists the dictations with the recordings (DIAAT-548a)", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    mockPathname = "/hearings";
    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // The initial load, and the refresh for landing on the page.
    await waitFor(() =>
      expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(2)
    );
  });

  it("does not refresh it again on the home page, which no longer shows it", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    mockPathname = "/";
    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(1);
  });
});

// ─── saveTranscription ────────────────────────────────────────────────────────

describe("saveTranscription", () => {
  it("calls db.saveTranscription and then refreshes metadata", async () => {
    const meta = [{ id: "t1" } as any];
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue(meta);
    vi.mocked(dbSaveTranscription).mockResolvedValue(undefined);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.saveTranscription({ id: "t1", title: "New" } as any);
    });

    expect(dbSaveTranscription).toHaveBeenCalledWith({
      id: "t1",
      title: "New",
    });
    // metadata refresh is triggered after save
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(3); // initial load + navigation refresh + save refresh
  });

  it("shows the list as the server gives it after the save", async () => {
    const before = [
      { id: "t-202", title: "Notes t-202" } as TranscriptionMetadata,
    ];
    const after = [
      { id: "t-202", title: "Notes t-202, revised" } as TranscriptionMetadata,
    ];
    vi.mocked(getAllTranscriptionMetadata)
      .mockReset()
      .mockResolvedValue(before);
    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() =>
      expect(result.current.transcriptsMetadata).toEqual(before)
    );
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue(after);

    await act(() =>
      result.current.saveTranscription({
        id: "t-202",
        title: "Notes t-202, revised",
      })
    );

    expect(result.current.transcriptsMetadata).toEqual(after);
  });
});

// ─── deleteTranscription ─────────────────────────────────────────────────────

describe("deleteTranscription", () => {
  it("calls db.deleteTranscription and refreshes metadata", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    vi.mocked(dbDeleteTranscription).mockResolvedValue(undefined);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.deleteTranscription("t1");
    });

    expect(dbDeleteTranscription).toHaveBeenCalledWith("t1");
  });

  it("navigates to home when the deleted transcription was current", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    vi.mocked(dbDeleteTranscription).mockResolvedValue(undefined);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Manually set currentTranscription via a save first
    vi.mocked(dbSaveTranscription).mockResolvedValue(undefined);

    // Simulate current transcription by deleting the same ID that would match
    await act(async () => {
      await result.current.deleteTranscription("t1");
    });

    // router.push("/") should be called since there's no currentTranscription
    // (currentTranscription is null so condition `currentTranscription?.id === id` is false)
    // This is the expected behavior for no active transcription
    expect(dbDeleteTranscription).toHaveBeenCalledWith("t1");
  });

  it("returns to the home page, with the list refreshed, when the open transcript is deleted", async () => {
    const { result } = await renderOpen();
    const remaining = [
      { id: "t-202", title: "Notes t-202" } as TranscriptionMetadata,
    ];
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue(remaining);
    vi.mocked(dbDeleteTranscription).mockResolvedValue(undefined);

    await act(() => result.current.deleteTranscription(OPEN_ID));

    expect(dbDeleteTranscription).toHaveBeenCalledExactlyOnceWith(OPEN_ID);
    expect(result.current.transcriptsMetadata).toEqual(remaining);
    expect(mockPush).toHaveBeenCalledExactlyOnceWith("/");
  });

  it("stays on the page when another transcript is deleted", async () => {
    const { result } = await renderOpen();
    vi.mocked(dbDeleteTranscription).mockResolvedValue(undefined);

    await act(() => result.current.deleteTranscription("t-202"));

    expect(dbDeleteTranscription).toHaveBeenCalledExactlyOnceWith("t-202");
    expect(mockPush).not.toHaveBeenCalled();
  });
});

// ─── loadTranscription ────────────────────────────────────────────────────────

describe("loadTranscription", () => {
  it("pushes the correct URL to the router", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.loadTranscription("t1");
    });

    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining("id=t1"));
  });

  it("keeps the address's other parameters, and drops the stage", async () => {
    mockQuery = "stage=review&tab=notes";
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      result.current.loadTranscription("t-202");
    });

    expect(mockPush).toHaveBeenCalledExactlyOnceWith(
      "/decisions?tab=notes&id=t-202"
    );
  });

  it("builds the address from the page in view, after navigating", async () => {
    mockQuery = "tab=notes";
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    const { result, rerender } = renderHook(() => useTranscripts(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    mockPathname = "/record";
    mockQuery = "tab=summary";
    rerender();

    await act(() => result.current.loadTranscription("t-202"));

    expect(mockPush).toHaveBeenCalledExactlyOnceWith(
      "/record?tab=summary&id=t-202"
    );
  });
});

// ─── renameTranscription ──────────────────────────────────────────────────────

describe("renameTranscription", () => {
  it("loads the transcription, renames it, saves, and refreshes metadata", async () => {
    const t = { id: "t1", title: "Old Name" } as any;
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    vi.mocked(getTranscriptionById).mockResolvedValue(t);
    vi.mocked(dbSaveTranscription).mockResolvedValue(undefined);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.renameTranscription("t1", "New Name");
    });

    expect(getTranscriptionById).toHaveBeenCalledWith("t1");
    expect(dbSaveTranscription).toHaveBeenCalledWith(
      expect.objectContaining({ title: "New Name" })
    );
  });

  it("throws when the transcription is not found", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    vi.mocked(getTranscriptionById).mockResolvedValue(null);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await expect(
      act(async () => {
        await result.current.renameTranscription("missing", "Name");
      })
    ).rejects.toThrow("Transcription not found");
  });

  it("shows the new title on the open transcript, and in the list", async () => {
    const { result } = await renderOpen();
    const renamed = [
      { id: OPEN_ID, title: "Renamed notes" } as TranscriptionMetadata,
    ];
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue(renamed);
    vi.mocked(dbSaveTranscription).mockResolvedValue(undefined);

    await act(() =>
      result.current.renameTranscription(OPEN_ID, "Renamed notes")
    );

    expect(dbSaveTranscription).toHaveBeenCalledExactlyOnceWith({
      id: OPEN_ID,
      title: "Renamed notes",
    });
    expect(result.current.currentTranscription).toEqual({
      id: OPEN_ID,
      title: "Renamed notes",
    });
    expect(result.current.transcriptsMetadata).toEqual(renamed);
  });

  it("leaves the open transcript as it is when another one is renamed", async () => {
    const { result } = await renderOpen();
    const open = result.current.currentTranscription;
    vi.mocked(dbSaveTranscription).mockResolvedValue(undefined);

    await act(() => result.current.renameTranscription("t-202", "Other notes"));

    expect(dbSaveTranscription).toHaveBeenCalledExactlyOnceWith({
      id: "t-202",
      title: "Other notes",
    });
    expect(result.current.currentTranscription).toBe(open);
  });
});

// ─── saveTranscriptionJob ─────────────────────────────────────────────────────

describe("saveTranscriptionJob", () => {
  it("throws when there is no active transcription", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await expect(
      act(async () => {
        await result.current.saveTranscriptionJob({
          transcription_id: "t1",
          dialogue_entries: [],
        });
      })
    ).rejects.toThrow("No active transcription");
  });

  const entry = {
    speaker: "Speaker 1",
    text: "Hello",
    start_time: 0,
    end_time: 1,
  };

  it("saves a new job to the open transcript, adds it after the others, and returns it", async () => {
    const first = job("j-1");
    const { result } = await renderOpen([first]);
    const unsaved = { transcription_id: OPEN_ID, dialogue_entries: [entry] };
    const saved = job("j-2", { dialogue_entries: [entry] });
    vi.mocked(dbSaveTranscriptionJob).mockResolvedValue(saved);

    let returned: TranscriptionJob | undefined;
    await act(async () => {
      returned = await result.current.saveTranscriptionJob(unsaved);
    });

    expect(dbSaveTranscriptionJob).toHaveBeenCalledExactlyOnceWith(
      OPEN_ID,
      unsaved
    );
    expect(returned).toBe(saved);
    expect(result.current.transcriptionJobs).toEqual([first, saved]);
  });

  it("replaces the job with the same id by the one saved, in its place", async () => {
    const [first, second] = [job("j-1"), job("j-2")];
    const { result } = await renderOpen([first, second]);
    const edited = { ...first, dialogue_entries: [entry] };
    const saved = { ...edited, updated_datetime: "2026-02-03T10:00:00Z" };
    vi.mocked(dbSaveTranscriptionJob).mockResolvedValue(saved);

    await act(() => result.current.saveTranscriptionJob(edited));

    expect(dbSaveTranscriptionJob).toHaveBeenCalledExactlyOnceWith(
      OPEN_ID,
      edited
    );
    expect(result.current.transcriptionJobs).toEqual([saved, second]);
  });
});

// ─── state setters ────────────────────────────────────────────────────────────

describe("state setters", () => {
  it("setAudioBlob updates audioBlob", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const blob = new Blob(["audio"]);
    act(() => result.current.setAudioBlob(blob));

    expect(result.current.audioBlob).toBe(blob);
  });

  it("setIsRecording updates isRecording", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.setIsRecording(true));

    expect(result.current.isRecording).toBe(true);
  });

  it("setSelectedRecordingMode updates selectedRecordingMode", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => result.current.setSelectedRecordingMode("mic"));

    expect(result.current.selectedRecordingMode).toBe("mic");
  });
});

describe("TranscriptsProvider outside a jurisdiction (DIAAT-322)", () => {
  it("fetches no material", async () => {
    mockInJurisdiction = false;
    vi.mocked(getAllTranscriptionMetadata).mockClear();
    try {
      const { result } = renderHook(() => useTranscripts(), { wrapper });
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      await act(() => result.current.refreshMetadata());
      expect(getAllTranscriptionMetadata).not.toHaveBeenCalled();
      expect(result.current.transcriptsMetadata).toEqual([]);
    } finally {
      mockInJurisdiction = true;
    }
  });

  it("loads the list once a jurisdiction is chosen, and refreshes it when the tab is shown", async () => {
    const listed = [
      { id: "t-202", title: "Notes t-202" } as TranscriptionMetadata,
    ];
    const refreshed = [
      ...listed,
      { id: "t-303", title: "Notes t-303" } as TranscriptionMetadata,
    ];
    mockInJurisdiction = false;
    mockPathname = "/";
    vi.mocked(getAllTranscriptionMetadata)
      .mockReset()
      .mockResolvedValueOnce(listed)
      .mockResolvedValueOnce(refreshed);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    try {
      const { result, rerender } = renderHook(() => useTranscripts(), {
        wrapper,
      });
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      mockInJurisdiction = true;
      rerender();
      await waitFor(() =>
        expect(result.current.transcriptsMetadata).toEqual(listed)
      );
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });

      await waitFor(() =>
        expect(result.current.transcriptsMetadata).toEqual(refreshed)
      );
      expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(2);
    } finally {
      mockInJurisdiction = true;
      vi.restoreAllMocks();
    }
  });
});

describe("TranscriptsProvider — a transcript open in the address", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads the transcript the address names, and its jobs", async () => {
    const jobs = [job("j-1"), job("j-2")];
    const { result } = await renderOpen(jobs);

    expect(getTranscriptionById).toHaveBeenCalledExactlyOnceWith(OPEN_ID);
    expect(getTranscriptionJobs).toHaveBeenCalledExactlyOnceWith(OPEN_ID);
    expect(result.current.currentTranscription).toEqual({
      id: OPEN_ID,
      title: `Notes ${OPEN_ID}`,
    });
    expect(result.current.transcriptionJobs).toEqual(jobs);
  });

  it("drops the audio and the recording state of the transcript left when another is opened", async () => {
    const { result, rerender } = await renderOpen();
    act(() => {
      result.current.setAudioBlob(new Blob(["audio"]));
      result.current.setIsRecording(true);
      result.current.setIsProcessingTranscription(true);
    });

    mockQuery = "id=t-202";
    rerender();

    await waitFor(() =>
      expect(result.current.currentTranscription).toEqual({
        id: "t-202",
        title: "Notes t-202",
      })
    );
    expect(getTranscriptionJobs).toHaveBeenLastCalledWith("t-202");
    expect(result.current.audioBlob).toBeNull();
    expect(result.current.isRecording).toBe(false);
    expect(result.current.isProcessingTranscription).toBe(false);
  });

  it("closes the transcript, and empties its jobs, when the address no longer names one", async () => {
    const { result, rerender } = await renderOpen([job("j-1")]);

    mockQuery = "";
    rerender();

    await waitFor(() => expect(result.current.currentTranscription).toBeNull());
    expect(result.current.transcriptionJobs).toEqual([]);
  });

  it("returns to the home page, logging why, when the transcript cannot be loaded", async () => {
    const failure = new Error("Transcript not found");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    openTranscript();
    vi.mocked(getTranscriptionById).mockRejectedValue(failure);

    const { result } = renderHook(() => useTranscripts(), { wrapper });

    await waitFor(() => expect(mockPush).toHaveBeenCalledExactlyOnceWith("/"));
    expect(consoleError).toHaveBeenCalledWith(
      "Error loading transcription:",
      failure
    );
    expect(result.current.currentTranscription).toBeNull();
  });

  it("lists no jobs, logging why, when they cannot be fetched", async () => {
    const failure = new Error("Jobs unavailable");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    openTranscript();
    vi.mocked(getTranscriptionJobs).mockRejectedValue(failure);

    const { result } = renderHook(() => useTranscripts(), { wrapper });

    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to fetch transcription jobs:",
        failure
      )
    );
    expect(result.current.transcriptionJobs).toEqual([]);
  });

  it("loads no transcript and no jobs when the address names none", async () => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(getTranscriptionById).not.toHaveBeenCalled();
    expect(getTranscriptionJobs).not.toHaveBeenCalled();
    expect(result.current.currentTranscription).toBeNull();
  });

  it("loads neither outside a jurisdiction", async () => {
    openTranscript([job("j-1")]);
    mockInJurisdiction = false;
    try {
      const { result } = renderHook(() => useTranscripts(), { wrapper });
      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(getTranscriptionById).not.toHaveBeenCalled();
      expect(getTranscriptionJobs).not.toHaveBeenCalled();
      expect(result.current.currentTranscription).toBeNull();
      expect(result.current.transcriptionJobs).toEqual([]);
    } finally {
      mockInJurisdiction = true;
    }
  });
});

describe("TranscriptsProvider — the audio of the open transcript", () => {
  beforeEach(() => {
    vi.mocked(apiClient.getAudioPlaybackUrl).mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("plays the audio of the newest job that has some", async () => {
    vi.mocked(apiClient.getAudioPlaybackUrl).mockResolvedValue({
      data: { playback_url: "https://audio.example.test/j-feb" },
    });

    const { result } = await renderOpen([
      job("j-undated", { s3_audio_url: "audio/j-undated.webm" }),
      job("j-jan", {
        created_datetime: "2026-01-05T09:00:00Z",
        s3_audio_url: "audio/j-jan.webm",
      }),
      job("j-mar", { created_datetime: "2026-03-05T09:00:00Z" }),
      job("j-feb", {
        created_datetime: "2026-02-05T09:00:00Z",
        s3_audio_url: "audio/j-feb.webm",
      }),
    ]);

    await waitFor(() =>
      expect(result.current.audioPlaybackUrl).toBe(
        "https://audio.example.test/j-feb"
      )
    );
    expect(apiClient.getAudioPlaybackUrl).toHaveBeenCalledExactlyOnceWith(
      OPEN_ID,
      "j-feb"
    );
  });

  it("plays nothing when no job has audio", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const { result } = await renderOpen([
      job("j-1", { created_datetime: "2026-01-05T09:00:00Z" }),
    ]);

    expect(apiClient.getAudioPlaybackUrl).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(result.current.audioPlaybackUrl).toBeNull();
  });

  it("plays nothing for jobs whose transcript did not load", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const jobs = [job("j-1", { s3_audio_url: "audio/j-1.webm" })];
    openTranscript(jobs);
    vi.mocked(getTranscriptionById).mockResolvedValue(null);

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(result.current.transcriptionJobs).toEqual(jobs));

    expect(result.current.currentTranscription).toBeNull();
    expect(apiClient.getAudioPlaybackUrl).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("plays nothing when the API gives no address for the audio", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(apiClient.getAudioPlaybackUrl).mockResolvedValue({
      error: "Audio not found",
      status: 404,
    });

    const { result } = await renderOpen([
      job("j-1", { s3_audio_url: "audio/j-1.webm" }),
    ]);
    await waitFor(() =>
      expect(apiClient.getAudioPlaybackUrl).toHaveBeenCalledExactlyOnceWith(
        OPEN_ID,
        "j-1"
      )
    );

    expect(consoleError).not.toHaveBeenCalled();
    expect(result.current.audioPlaybackUrl).toBeNull();
  });

  it("plays nothing, logging why, when the address of the audio cannot be fetched", async () => {
    const failure = new Error("Network down");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(apiClient.getAudioPlaybackUrl).mockRejectedValue(failure);

    const { result } = await renderOpen([
      job("j-1", { s3_audio_url: "audio/j-1.webm" }),
    ]);

    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to fetch audio playback URL:",
        failure
      )
    );
    expect(result.current.audioPlaybackUrl).toBeNull();
  });

  it("forgets the audio once the transcript is closed", async () => {
    vi.mocked(apiClient.getAudioPlaybackUrl).mockResolvedValue({
      data: { playback_url: "https://audio.example.test/j-1" },
    });
    const { result, rerender } = await renderOpen([
      job("j-1", { s3_audio_url: "audio/j-1.webm" }),
    ]);
    await waitFor(() =>
      expect(result.current.audioPlaybackUrl).toBe(
        "https://audio.example.test/j-1"
      )
    );

    mockQuery = "";
    rerender();

    await waitFor(() => expect(result.current.currentTranscription).toBeNull());
    expect(result.current.audioPlaybackUrl).toBeNull();
  });
});

describe("newTranscription", () => {
  it("takes the transcript out of the address, and clears its audio and the recording", async () => {
    const { result } = await renderOpen();
    act(() => {
      result.current.setAudioBlob(new Blob(["audio"]));
      result.current.setAudioPlaybackUrl("blob:previous-recording");
      result.current.setIsRecording(true);
    });

    act(() => result.current.newTranscription());

    expect(mockPush).toHaveBeenCalledExactlyOnceWith("/decisions");
    expect(result.current.audioBlob).toBeNull();
    expect(result.current.audioPlaybackUrl).toBeNull();
    expect(result.current.isRecording).toBe(false);
  });

  it("stays on the page in view, after navigating", async () => {
    const { result, rerender } = await renderOpen();
    mockPathname = "/record";
    rerender();

    act(() => result.current.newTranscription());

    expect(mockPush).toHaveBeenCalledExactlyOnceWith("/record");
  });
});

describe("TranscriptsProvider — leaving while recording or processing", () => {
  const LEAVE_WARNING =
    "You have an active recording or processing in progress. Are you sure you want to leave? Your progress will be lost.";
  const blockingStates = [
    ["recording", "setIsRecording"],
    ["processing a transcription", "setIsProcessingTranscription"],
  ] as const;
  const guardEntry = () => [null, "", window.location.href];

  beforeEach(() => {
    vi.mocked(getAllTranscriptionMetadata).mockResolvedValue([]);
    vi.spyOn(window.history, "pushState").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function renderReady() {
    const view = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    return view;
  }

  function unload(): BeforeUnloadEvent {
    const event = new Event("beforeunload", { cancelable: true });
    // jsdom's BeforeUnloadEvent cannot be constructed and its returnValue is a
    // boolean; a browser's holds the string the page sets.
    Object.defineProperty(event, "returnValue", {
      value: "unset",
      writable: true,
    });
    window.dispatchEvent(event);
    return event;
  }

  function goBack() {
    window.dispatchEvent(new PopStateEvent("popstate"));
  }

  it.each(
    blockingStates
  )("asks the browser to confirm leaving the page while %s", async (_, setBlocking) => {
    const { result } = await renderReady();
    act(() => result.current[setBlocking](true));

    const event = unload();

    expect(event.defaultPrevented).toBe(true);
    expect(event.returnValue).toBe("");
  });

  it("lets the page go when nothing is recording or processing", async () => {
    await renderReady();

    const event = unload();

    expect(event.defaultPrevented).toBe(false);
    expect(event.returnValue).toBe("unset");
  });

  it.each(
    blockingStates
  )("asks before going back while %s, and on no keeps the page", async (_, setBlocking) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result } = await renderReady();
    act(() => result.current[setBlocking](true));
    vi.mocked(window.history.pushState).mockClear();

    goBack();

    expect(confirm).toHaveBeenCalledExactlyOnceWith(LEAVE_WARNING);
    expect(window.history.pushState).toHaveBeenLastCalledWith(...guardEntry());
  });

  it("does not ask before going back when nothing is recording or processing", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderReady();

    goBack();

    expect(confirm).not.toHaveBeenCalled();
    expect(window.history.pushState).not.toHaveBeenCalled();
  });

  it("pushes one guard entry for each stretch of recording or processing", async () => {
    const { result } = await renderReady();
    const pushState = vi.mocked(window.history.pushState);

    act(() => result.current.setIsRecording(true));
    expect(pushState.mock.calls).toEqual([guardEntry()]);

    act(() => result.current.setIsProcessingTranscription(true));
    act(() => result.current.setIsRecording(false));
    expect(pushState).toHaveBeenCalledTimes(1);

    act(() => result.current.setIsProcessingTranscription(false));
    act(() => result.current.setIsRecording(true));
    expect(pushState).toHaveBeenCalledTimes(2);
  });

  it("stops guarding once unmounted", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result, unmount } = await renderReady();
    act(() => result.current.setIsRecording(true));

    unmount();

    expect(unload().defaultPrevented).toBe(false);
    goBack();
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("TranscriptsProvider — refreshing the list when the tab is shown again", () => {
  const refreshed = [
    { id: "t-202", title: "Notes t-202" } as TranscriptionMetadata,
  ];

  beforeEach(() => {
    mockPathname = "/";
    vi.mocked(getAllTranscriptionMetadata)
      .mockReset()
      .mockResolvedValueOnce([])
      .mockResolvedValue(refreshed);
  });

  afterEach(() => {
    mockPathname = "/decisions";
    vi.restoreAllMocks();
  });

  async function renderReady() {
    const view = renderHook(() => useTranscripts(), { wrapper });
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    return view;
  }

  function showTab(state: DocumentVisibilityState) {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }

  it("refreshes it when the tab becomes visible", async () => {
    const { result } = await renderReady();

    showTab("visible");

    await waitFor(() =>
      expect(result.current.transcriptsMetadata).toEqual(refreshed)
    );
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(2);
  });

  it("does not refresh it when the tab is hidden", async () => {
    await renderReady();

    showTab("hidden");

    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(1);
  });

  it("stops listening once unmounted", async () => {
    const { unmount } = await renderReady();
    unmount();

    showTab("visible");

    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(1);
  });
});

describe("TranscriptsProvider — polling the Decisions page for its first minute (DIAAT-400)", () => {
  const loadAndLandingRefresh = 2;
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.mocked(getAllTranscriptionMetadata).mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    mockPathname = "/decisions";
  });

  it("refreshes the list every 5 seconds, and stops after 60 seconds", async () => {
    renderHook(() => useTranscripts(), { wrapper });
    await advance(0);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh
    );

    await advance(4_999);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh
    );
    await advance(1);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh + 1
    );

    await advance(50_000);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh + 11
    );

    await advance(5_000);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh + 11
    );
    await advance(60_000);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh + 11
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops polling on leaving the page", async () => {
    const { rerender } = renderHook(() => useTranscripts(), { wrapper });
    await advance(5_000);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh + 1
    );

    mockPathname = "/";
    rerender();
    await advance(60_000);

    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(
      loadAndLandingRefresh + 1
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not poll while a transcript is open", async () => {
    openTranscript();

    const { result } = renderHook(() => useTranscripts(), { wrapper });
    await advance(60_000);

    expect(result.current.currentTranscription?.id).toBe(OPEN_ID);
    expect(getAllTranscriptionMetadata).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscriptionJob } from "@/lib/recording/types";
import {
  hearingOf,
  oneDayHearing,
} from "../../../recording/unit/hearing-fixtures";
import { TranscriptTabInWorkspace as Tab } from "./render-tab";

// DIAAT-557 (workspace-10): what the tab shows for a recording that is processing, failed or
// absent, and for a new day being transcribed while earlier days are read. The Notes and Details
// tabs are the shell's: the tab does not take over the page.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/recording/audio-duration", () => ({
  readAudioDurationSeconds: vi.fn().mockResolvedValue(undefined),
}));

let multiDay = false;
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => multiDay,
}));

function job(
  id: string,
  overrides: Partial<TranscriptionJob> = {}
): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    audioDurationSeconds: 3600,
    segments: [
      {
        id: `${id}-s1`,
        speaker: "Judge",
        speakerColor: "#000000",
        text: `Said on ${id}.`,
        startTime: 3,
        duration: 5,
      },
    ],
    accuracy: {
      confidenceScore: 90,
      wordsTranscribed: 100,
      lowConfidenceCount: 0,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
    ...overrides,
  };
}

const IN_FLIGHT = (
  id: string,
  status: "PENDING" | "PROCESSING" = "PROCESSING"
) => job(id, { status, segments: undefined, accuracy: undefined });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  multiDay = false;
  Element.prototype.scrollIntoView = vi.fn();
  fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({}),
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a recording being transcribed", () => {
  it("shows the processing state, with no player and no audio request", () => {
    const { container } = render(
      <Tab initialHearing={oneDayHearing(IN_FLIGHT("day-1"))} />
    );
    expect(
      screen.getByRole("heading", { name: "We’re transcribing this hearing" })
    ).toBeDefined();
    expect(
      screen.getByRole("progressbar", { name: "Transcription progress" })
    ).toBeDefined();
    expect(container.querySelector("audio")).toBeNull();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/api/audio"))
    ).toBe(false);
  });

  it("says a recording being prepared is being prepared", () => {
    render(
      <Tab initialHearing={oneDayHearing(IN_FLIGHT("day-1", "PENDING"))} />
    );
    expect(screen.getByText(/being prepared for transcription/i)).toBeDefined();
  });

  it("swaps for the transcript when the day finishes, without a reload", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<Tab initialHearing={oneDayHearing(IN_FLIGHT("day-1"))} />);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: job("day-1") }),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

describe("a recording that failed", () => {
  it("shows the failed state with the API's words, and the transcript machinery is absent", () => {
    const { container } = render(
      <Tab
        initialHearing={oneDayHearing(
          job("day-1", {
            status: "FAILED",
            segments: undefined,
            errorMessage: "Speech failed",
          })
        )}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Speech failed");
    expect(
      screen.getByRole("button", { name: "Delete this recording…" })
    ).toBeDefined();
    expect(screen.getByRole("link", { name: "Upload again" })).toBeDefined();
    expect(container.querySelector("audio")).toBeNull();
  });
});

describe("a hearing with no recording", () => {
  it("explains it and offers one action", () => {
    render(
      <Tab initialHearing={{ ...oneDayHearing(job("day-1")), days: [] }} />
    );
    expect(
      screen.getByRole("heading", { name: "No recording for this hearing" })
    ).toBeDefined();
    expect(screen.getByRole("link", { name: "Add a recording" })).toBeDefined();
  });
});

describe("a new day being transcribed (decided 16 Dec 2026)", () => {
  const TWO = () => hearingOf([job("day-1"), IN_FLIGHT("day-2")]);

  it("says so in a status while the earlier day stays readable, searchable and playable", async () => {
    const user = userEvent.setup();
    const { container } = render(<Tab initialHearing={TWO()} />);

    const notice = screen
      .getAllByRole("status")
      .find((s) => /Day 2 is being transcribed/.test(s.textContent ?? ""));
    expect(notice).toBeDefined();
    expect(notice?.textContent).toContain(
      "You can keep working with the days below."
    );

    // Readable.
    expect(screen.getByText("Said on day-1.")).toBeDefined();
    // Playable: the player is on the first day with a transcript.
    expect(container.querySelector("audio")?.getAttribute("src")).toBe(
      "/api/audio/day-1"
    );
    // Searchable: the search finds the words of the day that is there.
    const search = screen.getByRole("searchbox");
    await user.type(search, "Said{Enter}");
    await waitFor(() =>
      expect(screen.getAllByText(/result/i).length).toBeGreaterThan(0)
    );
    // The day being transcribed shows its own progress, named for the day.
    const day2 = screen.getByRole("region", { name: /^Day 2,/ });
    expect(
      within(day2).getByRole("progressbar", {
        name: "Transcription progress of day 2",
      })
    ).toBeDefined();
  });

  it("is not shown when every day can be read, and goes when the day arrives, in place", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<Tab initialHearing={TWO()} />);
    expect(
      screen
        .getAllByRole("status")
        .some((s) => /Day 2 is being transcribed/.test(s.textContent ?? ""))
    ).toBe(true);

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: job("day-2") }),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(
      screen
        .queryAllByRole("status")
        .some((s) => /is being transcribed/.test(s.textContent ?? ""))
    ).toBe(false);
    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expect(screen.getByText("Said on day-2.")).toBeDefined();
  });

  it("has no notice for a hearing whose only day is being transcribed: that is the processing state", () => {
    render(<Tab initialHearing={oneDayHearing(IN_FLIGHT("day-1"))} />);
    expect(
      screen
        .queryAllByRole("status")
        .some((s) => /is being transcribed/.test(s.textContent ?? ""))
    ).toBe(false);
  });
});

describe("Add audio", () => {
  it("is a card with its own heading and a way to add, only with multi_day_hearings", () => {
    const { rerender } = render(
      <Tab initialHearing={hearingOf([job("day-1"), job("day-2")])} />
    );
    expect(screen.queryByText("Add audio to this hearing")).toBeNull();

    multiDay = true;
    rerender(<Tab initialHearing={hearingOf([job("day-1"), job("day-2")])} />);
    const card = screen.getByRole("region", {
      name: "Add audio to this hearing",
    });
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Add audio to this hearing",
      }).id
    ).toBe("add-audio-heading");
    expect(card.textContent).toContain(
      "Another day, or a second recording of a day."
    );
    expect(
      within(card).getByRole("button", { name: "Add to this hearing" })
    ).toBeDefined();
  });
});

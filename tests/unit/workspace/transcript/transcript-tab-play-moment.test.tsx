import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-545 (decision-20): a quote's time button on the Decision tab asks the workspace for a moment;
// the Transcript tab takes the request when it is here, goes to that day and time and plays, and says
// what it is playing. The tab is the real one; jsdom's audio element is told to play and pause.

vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => true,
}));

import {
  MOMENT_DAY_GONE,
  MOMENT_PLAY_FAILED,
  MOMENT_TTL_MS,
  PlayMomentProvider,
  type PlayMomentValue,
  usePlayMoment,
} from "@/components/workspace/transcript/play-moment";
import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf } from "../../../recording/unit/hearing-fixtures";
import "../dom-matchers";
import "./render-tab";

function job(id: string): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    segments: [
      {
        id: `${id}-s1`,
        speaker: "Judge",
        speakerColor: "#000000",
        text: `Said on ${id}.`,
        startTime: 3,
        duration: 50,
      },
    ],
    accuracy: {
      confidenceScore: 90,
      wordsTranscribed: 10,
      lowConfidenceCount: 0,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
  };
}

let moments: PlayMomentValue | null = null;
function Requests(): ReactNode {
  const value = usePlayMoment();
  useEffect(() => {
    moments = value;
  });
  return null;
}

const HEARING = hearingOf([job("day-1"), job("day-2")]);

function Tree({ show }: { show: boolean }) {
  return (
    <HearingWorkspaceProvider hearingId={HEARING.id} initialHearing={HEARING}>
      <TranscriptHandleProvider>
        <PlayMomentProvider>
          <Requests />
          {show ? <TranscriptTab /> : null}
        </PlayMomentProvider>
      </TranscriptHandleProvider>
    </HearingWorkspaceProvider>
  );
}

function renderTab(show = true) {
  return render(<Tree show={show} />);
}

const audioOf = (container: HTMLElement) =>
  container.querySelector("audio") as HTMLAudioElement;

let played: HTMLMediaElement[];

beforeEach(() => {
  moments = null;
  played = [];
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
  );
  const playing = new WeakSet<HTMLMediaElement>();
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(
    function (this: HTMLMediaElement) {
      return !playing.has(this);
    }
  );
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement
  ) {
    playing.add(this);
    played.push(this);
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement
  ) {
    if (playing.delete(this)) this.dispatchEvent(new Event("pause"));
  });
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const announced = () =>
  Array.from(document.querySelectorAll('[role="status"]')).map(
    (el) => el.textContent ?? ""
  );

describe("a moment asked for from another tab", () => {
  it("plays that time on the day already in the player, and says so", async () => {
    const { container } = renderTab();
    await screen.findByText("Said on day-1.");
    act(() => {
      moments?.request({
        jobId: "day-1",
        time: 20,
        announce: "Playing Ms Okafor at day 1, 0:20",
      });
    });
    await waitFor(() => expect(played).toHaveLength(1));
    expect(audioOf(container).currentTime).toBe(20);
    await waitFor(() =>
      expect(
        announced().some((t) => t.includes("Playing Ms Okafor at day 1, 0:20"))
      ).toBe(true)
    );
    // Taken: nothing is left to play again when the tab is next opened.
    expect(moments?.pending).toBeNull();
  });

  it("goes to another day and plays from the time once that day's audio has loaded", async () => {
    const { container } = renderTab();
    await screen.findByText("Said on day-1.");
    act(() => {
      moments?.request({
        jobId: "day-2",
        time: 30,
        announce: "Playing Judge at day 2, 0:30",
      });
    });
    await waitFor(() =>
      expect(audioOf(container).getAttribute("src")).toContain(
        "/api/audio/day-2"
      )
    );
    expect(played).toHaveLength(0);
    fireEvent(audioOf(container), new Event("loadedmetadata"));
    expect(audioOf(container).currentTime).toBe(30);
    expect(played).toHaveLength(1);
  });

  it("takes a request made before the tab was open, once it opens", async () => {
    const view = renderTab(false);
    act(() => {
      moments?.request({
        jobId: "day-1",
        time: 5,
        announce: "Playing Judge at day 1, 0:05",
      });
    });
    expect(played).toHaveLength(0);
    view.rerender(<Tree show />);
    await waitFor(() => expect(played).toHaveLength(1));
    expect(audioOf(view.container).currentTime).toBe(5);
    expect(moments?.pending).toBeNull();
  });

  it("says when the day is no longer in the hearing, and plays nothing", async () => {
    renderTab();
    await screen.findByText("Said on day-1.");
    act(() => {
      moments?.request({
        jobId: "day-gone",
        time: 5,
        announce: "Playing Judge at 0:05",
      });
    });
    await waitFor(() =>
      expect(announced().some((t) => t.trim() === MOMENT_DAY_GONE)).toBe(true)
    );
    expect(played).toHaveLength(0);
  });
});

describe("when the audio does not start", () => {
  it("does not say it is playing: it says it could not play", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(() =>
      Promise.reject(new DOMException("blocked", "NotAllowedError"))
    );
    renderTab();
    await screen.findByText("Said on day-1.");
    act(() => {
      moments?.request({
        jobId: "day-1",
        time: 20,
        announce: "Playing Ms Okafor at day 1, 0:20",
      });
    });
    await waitFor(() =>
      expect(announced().some((t) => t.trim() === MOMENT_PLAY_FAILED)).toBe(
        true
      )
    );
    expect(announced().some((t) => t.includes("Playing"))).toBe(false);
  });

  it("does not say it is playing when that day's audio fails to load", async () => {
    const { container } = renderTab();
    await screen.findByText("Said on day-1.");
    act(() => {
      moments?.request({
        jobId: "day-2",
        time: 30,
        announce: "Playing Judge at day 2, 0:30",
      });
    });
    await waitFor(() =>
      expect(audioOf(container).getAttribute("src")).toContain(
        "/api/audio/day-2"
      )
    );
    act(() => {
      audioOf(container).dispatchEvent(new Event("error"));
    });
    await waitFor(() =>
      expect(announced().some((t) => t.trim() === MOMENT_PLAY_FAILED)).toBe(
        true
      )
    );
    expect(announced().some((t) => t.includes("Playing"))).toBe(false);
  });
});

describe("a request nobody picked up", () => {
  it("does not play when the tab is opened for another reason, long after", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const view = renderTab(false);
      act(() => {
        moments?.request({
          jobId: "day-1",
          time: 5,
          announce: "Playing Judge at day 1, 0:05",
        });
      });
      act(() => {
        vi.advanceTimersByTime(MOMENT_TTL_MS + 1000);
      });
      view.rerender(<Tree show />);
      await screen.findByText("Said on day-1.");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(played).toHaveLength(0);
      expect(announced().some((t) => t.includes("Playing"))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

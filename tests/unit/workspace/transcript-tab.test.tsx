import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-557 (workspace-5): the Transcript tab mounts inside the workspace's provider, takes its
// hearing from it, leaves the page chrome to the shell, stops its audio when the tab is left, and
// asks the API for no more than the old page did.

vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
}));

import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { JobStatus, TranscriptionJob } from "@/lib/recording/types";
import {
  hearingOf,
  oneDayHearing,
} from "../../recording/unit/hearing-fixtures";
import { TranscriptTabInWorkspace } from "./transcript/render-tab";

function job(
  id: string,
  status: JobStatus = "COMPLETED",
  overrides: Partial<TranscriptionJob> = {}
): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status,
    segments:
      status === "COMPLETED"
        ? [
            {
              id: `${id}-s1`,
              speaker: "Judge",
              speakerColor: "#000000",
              text: `Said on ${id}.`,
              startTime: 3,
              duration: 5,
            },
          ]
        : undefined,
    accuracy:
      status === "COMPLETED"
        ? {
            confidenceScore: 90,
            wordsTranscribed: 100,
            lowConfidenceCount: 0,
            confidenceThreshold: 85,
            hasCorrections: false,
            hasBaseline: false,
          }
        : undefined,
    ...overrides,
  };
}

function ok(body: unknown, status = 200) {
  return { ok: true, status, json: () => Promise.resolve(body) };
}

let fetchMock: ReturnType<typeof vi.fn>;
const urlsFetched = () => fetchMock.mock.calls.map((call) => call[0] as string);

beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue(ok({}));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the Transcript tab in the workspace", () => {
  it("draws the hearing the workspace holds: heading, audio from the tab's jurisdiction, passages", () => {
    const { container } = render(
      <TranscriptTabInWorkspace initialHearing={oneDayHearing(job("day-1"))} />
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Transcript" })
    ).toBeDefined();
    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expect(screen.getByText("1 segments")).toBeDefined();
    const audio = container.querySelectorAll("audio");
    expect(audio).toHaveLength(1);
    expect(audio[0].getAttribute("src")).toContain("/api/audio/day-1");
    expect(
      screen.getByRole("button", { name: "Back 10 seconds" })
    ).toBeDefined();
    expect(
      screen.getByRole("search", { name: "Search the transcript" })
    ).toBeDefined();
  });

  it("draws no page chrome: that is the shell's header and drawers", () => {
    const { container } = render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([job("day-1"), job("day-2")])}
      />
    );

    expect(container.querySelector("h1")).toBeNull();
    expect(
      screen.queryByRole("link", { name: /back to hearing list/i })
    ).toBeNull();
    expect(screen.queryByText("First-tier Tribunal")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Change case reference" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Modification history/ })
    ).toBeNull();
    expect(screen.queryByRole("heading", { name: /history/i })).toBeNull();
    // Nothing of the day's status as a badge beside the file name: the header says it once.
    expect(screen.queryByText("Pending")).toBeNull();
  });

  it("keeps what the destination units have not taken yet: the date line and Add audio's flag; the side panel is gone (the About drawer holds it)", () => {
    render(
      <TranscriptTabInWorkspace initialHearing={oneDayHearing(job("day-1"))} />
    );

    expect(screen.getByText(/Date of the hearing:/)).toBeDefined();
    expect(screen.getByText("10 November 2026")).toBeDefined();
    // Add audio and the date change are behind `multi_day_hearings`, off in this file.
    expect(screen.queryByText("Add audio to this hearing")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change date/ })).toBeNull();
    // No side panel (SD-8): accuracy, speakers and words to check are in the About drawer.
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByText("Transcript confidence")).toBeNull();
  });

  it("draws nothing for a workspace with no hearing (the live dictation)", () => {
    const { container } = render(
      <HearingWorkspaceProvider hearingId="current" initialHearing={null}>
        <TranscriptTab />
      </HearingWorkspaceProvider>
    );
    expect(container.innerHTML).toBe("");
  });

  it("draws nothing outside a workspace", () => {
    const { container } = render(<TranscriptTab />);
    expect(container.innerHTML).toBe("");
  });

  it("shows a recording still being transcribed as the old page did, without a status badge", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(job("day-1", "PROCESSING"))}
      />
    );
    expect(
      screen.getByText(/Transcription is still in progress/)
    ).toBeDefined();
    expect(screen.getByText("day-1.mp3")).toBeDefined();
    expect(screen.queryByText("Processing")).toBeNull();
  });

  it("shows several days under their headings, one list", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([job("day-1"), job("day-2")])}
      />
    );
    for (const n of [1, 2]) {
      const day = screen.getByRole("region", {
        name: new RegExp(`^Day ${n},`),
      });
      expect(within(day).getByText(`Said on day-${n}.`)).toBeDefined();
    }
    expect(screen.getByRole("combobox", { name: "Show" })).toBeDefined();
  });
});

describe("what the tab asks the API for", () => {
  it("reads no hearing and no day when everything is on the page already", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([job("day-1"), job("day-2")])}
      />
    );
    expect(urlsFetched()).toEqual([]);
  });

  it("asks again, on its own and a day at a time, every 5 seconds while a day is prepared or transcribed, never for the hearing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockResolvedValue(ok({ job: job("day-2", "PROCESSING") }));
    render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([job("day-1"), job("day-2", "PROCESSING")])}
      />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4900);
    });
    expect(urlsFetched()).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(urlsFetched()).toEqual(["/api/jobs/day-2"]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(urlsFetched()).toEqual(["/api/jobs/day-2", "/api/jobs/day-2"]);
    expect(urlsFetched().some((url) => url.includes("/api/hearings"))).toBe(
      false
    );
  });

  it("stops asking once the day is done, and when the tab is left", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockResolvedValue(ok({ job: job("day-1") }));
    const { unmount } = render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(job("day-1", "PROCESSING"))}
      />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(screen.getByText("Said on day-1.")).toBeDefined();
    const reads = fetchMock.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11000);
    });
    expect(fetchMock.mock.calls.length).toBe(reads);

    unmount();
    expect(fetchMock.mock.calls.length).toBe(reads);
  });

  it("loads a day's transcript when it is the day in the player, once, with the jurisdiction header path of the old page", async () => {
    const waiting = job("day-1", "COMPLETED", { segments: undefined });
    fetchMock.mockResolvedValue(ok({ job: job("day-1") }));
    render(
      <TranscriptTabInWorkspace initialHearing={oneDayHearing(waiting)} />
    );

    expect(await screen.findByText("Said on day-1.")).toBeDefined();
    expect(urlsFetched()).toEqual(["/api/jobs/day-1"]);
  });
});

describe("leaving the tab", () => {
  it("stops the audio (SD-16)", () => {
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => undefined);
    try {
      function Host() {
        const [open, setOpen] = useState(true);
        return (
          <>
            <button type="button" onClick={() => setOpen(false)}>
              Leave
            </button>
            {open && (
              <TranscriptTabInWorkspace
                initialHearing={oneDayHearing(job("day-1"))}
              />
            )}
          </>
        );
      }
      const { container } = render(<Host />);
      expect(container.querySelector("audio")).not.toBeNull();
      pause.mockClear();

      act(() => screen.getByRole("button", { name: "Leave" }).click());

      expect(container.querySelector("audio")).toBeNull();
      expect(pause).toHaveBeenCalled();
    } finally {
      pause.mockRestore();
    }
  });

  it("is where the hearing's state stays: a day read in the tab is still read when the tab comes back", async () => {
    const hearing = hearingOf([
      job("day-1"),
      job("day-2", "COMPLETED", { segments: undefined }),
    ]);
    fetchMock.mockResolvedValue(ok({ job: job("day-2") }));
    const user = userEvent.setup();
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <HearingWorkspaceProvider
          hearingId={hearing.id}
          initialHearing={hearing}
        >
          <TranscriptHandleProvider>
            <button type="button" onClick={() => setOpen((v) => !v)}>
              Toggle
            </button>
            {open && <TranscriptTab />}
          </TranscriptHandleProvider>
        </HearingWorkspaceProvider>
      );
    }
    render(<Host />);
    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 2" })
    );
    expect(await screen.findByText("Said on day-2.")).toBeDefined();
    expect(urlsFetched()).toEqual(["/api/jobs/day-2"]);

    await user.click(screen.getByRole("button", { name: "Toggle" }));
    await user.click(screen.getByRole("button", { name: "Toggle" }));

    expect(screen.getByText("Said on day-2.")).toBeDefined();
    expect(urlsFetched()).toEqual(["/api/jobs/day-2"]);
  });
});

describe("the sticky player and search strip", () => {
  it("keeps the page's scroll padding at their height, drops them when too tall, and cleans up", () => {
    const reports: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(report: () => void) {
          reports.push(report);
        }
        observe = () => undefined;
        disconnect = () => undefined;
      }
    );
    const windowHeight = window.innerHeight;
    const page = document.documentElement;
    try {
      const { unmount } = render(
        <TranscriptTabInWorkspace
          initialHearing={oneDayHearing(
            job("day-1", "COMPLETED", {
              lowConfidenceSegments: [
                {
                  speaker: "Judge",
                  speakerColor: "#000000",
                  startTime: 3,
                  confidence: 50,
                },
              ],
            })
          )}
        />
      );
      const strip = screen
        .getByRole("search", { name: "Search the transcript" })
        .closest<HTMLElement>(".sticky");
      expect(strip).not.toBeNull();
      expect(
        screen
          .getByRole("button", { name: "Back 10 seconds" })
          .closest(".sticky")
      ).toBe(strip);
      Object.defineProperty(strip, "offsetHeight", {
        configurable: true,
        value: 200,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: 600,
      });
      act(() => {
        for (const report of reports) report();
      });
      expect(strip?.style.position).toBe("");
      expect(page.style.scrollPaddingTop).toBe(
        "calc(200px + var(--chrome-top))"
      );

      // Zoomed in, the window holds fewer CSS pixels.
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: 300,
      });
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(strip?.style.position).toBe("static");
      expect(page.style.scrollPaddingTop).toBe("calc(0px + var(--chrome-top))");

      unmount();
      expect(page.style.scrollPaddingTop).toBe("");
    } finally {
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: windowHeight,
      });
    }
  });
});

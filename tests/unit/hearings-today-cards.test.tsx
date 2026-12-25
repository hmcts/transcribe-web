import {
  act,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";

// DIAAT-552b: the transcribing and needs-attention cards of Today.

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const recordingFetch = vi.fn();
vi.mock("@/lib/recording/browser-fetch", () => ({
  recordingFetch: (...args: unknown[]) => recordingFetch(...args),
}));

import { TodayCards } from "@/components/hearings/today/today-cards";
import { recordingItem } from "@/lib/hearings/list-model";
import {
  attentionItems,
  transcribingItems,
  transcribingSummary,
} from "@/lib/hearings/today-cards";
import type { HearingListItem } from "@/lib/hearings/types";
import {
  RECORDING_POLL_INTERVAL_MS,
  useRecordingHearings,
} from "@/lib/hearings/use-recording-hearings";
import { hearingRow } from "@/lib/recording/hearing-rows";
import type {
  HearingSummary,
  JobStageProgress,
  JobStatus,
} from "@/lib/recording/types";

// ─── fixtures ─────────────────────────────────────────────────────────────────

const NOW = "2026-12-17T09:30:00Z";

function secondsAgo(seconds: number): string {
  return new Date(Date.parse(NOW) - seconds * 1000).toISOString();
}

function recording(
  key: string,
  over: Partial<HearingListItem> = {}
): HearingListItem {
  const id = key.replace("recording:", "");
  return {
    key,
    source: "recording",
    id,
    reference: `PA/${id}/2026`,
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel: "1 Dec 2026",
    updatedAt: "2026-12-01T10:00:00Z",
    recording: { state: "ready" },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "href", href: `/recording/jobs/${id}` },
    can: { rename: false, download: false, markIssued: false, delete: true },
    ...over,
  };
}

function transcribing(
  id: string,
  job: {
    uploadedAt?: string;
    audioDurationSeconds?: number;
    progress?: JobStageProgress;
  } | null,
  percent = 40
): HearingListItem {
  return recording(`recording:${id}`, {
    status: "transcribing",
    recording: {
      state: "processing",
      progress: percent,
      ...(job ? { job: { uploadedAt: secondsAgo(60), ...job } } : {}),
    },
  });
}

function failed(id: string, note: string | null): HearingListItem {
  return recording(`recording:${id}`, {
    status: "attention",
    failureNote: note,
    recording: { state: "failed" },
  });
}

const live = () =>
  document.querySelector('[aria-live="polite"]') as HTMLElement;
const hearingHref = (item: HearingListItem) => `/recording/jobs/${item.id}`;
const cards = (items: HearingListItem[]) => (
  <TodayCards items={items} hearingHref={hearingHref} />
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  vi.useRealTimers();
  recordingFetch.mockReset();
});

// ─── the transcribing card ────────────────────────────────────────────────────

describe("a card for each recording being transcribed", () => {
  it("has the reference, the status word and a named progress bar with values", () => {
    render(
      cards([
        transcribing("a1", { audioDurationSeconds: 3000 }),
        transcribing("b2", { audioDurationSeconds: 3000 }),
      ])
    );
    const section = screen.getByRole("region", {
      name: "Needs your attention",
    });
    expect(within(section).getAllByRole("heading", { level: 3 })).toHaveLength(
      2
    );
    // The h3 cards sit under an h2 that names the region, not straight under the page's own.
    const h2 = within(section).getByRole("heading", { level: 2 });
    expect(h2.textContent).toBe("Needs your attention");
    expect(section.getAttribute("aria-labelledby")).toBe(h2.id);
    expect(h2.className).toContain("sr-only");
    expect(
      within(section).getByRole("heading", { name: "PA/a1/2026" })
    ).toBeTruthy();
    const bar = within(section).getByRole("progressbar", {
      name: "Transcription of PA/a1/2026",
    });
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    // 60 s of the 600 s estimate.
    expect(bar.getAttribute("aria-valuenow")).toBe("10");
    expect(
      within(section).getAllByText("Transcribing", { exact: false }).length
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("progressbar", { name: "Transcription of PA/b2/2026" })
    ).toBeTruthy();
  });

  it("says 'about N left' only when the audio length is known", () => {
    const { unmount } = render(
      cards([transcribing("a1", { audioDurationSeconds: 3000 })])
    );
    // 3000 s of audio is a 600 s estimate; 60 s have gone.
    expect(screen.getByText("about 9m left")).toBeTruthy();
    unmount();

    render(cards([transcribing("a1", {})]));
    expect(screen.queryByText(/left/)).toBeNull();
    expect(screen.queryByText(/longer than usual/)).toBeNull();
  });

  it("an unknown length leaves the bar without a value rather than inventing one", () => {
    render(cards([transcribing("a1", {})]));
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
    expect(bar.getAttribute("aria-label")).toBe("Transcription of PA/a1/2026");
  });

  it("says 'Taking longer than usual' instead of a time once past the estimate", () => {
    render(
      cards([
        transcribing("a1", {
          audioDurationSeconds: 3000,
          uploadedAt: secondsAgo(900),
        }),
      ])
    );
    expect(screen.getByText("Taking longer than usual")).toBeTruthy();
    expect(screen.queryByText(/left/)).toBeNull();
  });

  it("says less than a minute near the end", () => {
    render(
      cards([
        transcribing("a1", {
          audioDurationSeconds: 3000,
          uploadedAt: secondsAgo(590),
        }),
      ])
    );
    expect(screen.getByText("less than a minute left")).toBeTruthy();
  });

  it("words the stage as the job page does, joined with a dot", () => {
    render(
      cards([
        transcribing("a1", {
          audioDurationSeconds: 9360,
          progress: {
            stage: "transcribing",
            partsTotal: 5,
            partsDone: 2,
            submittedAt: secondsAgo(30),
          },
        }),
      ])
    );
    expect(
      screen.getByText(
        "Transcribing 2h 36m of audio · 2 of 5 parts transcribed"
      )
    ).toBeTruthy();
  });

  it.each([
    ["queued", "Waiting to start"],
    ["preparing", "Preparing audio…"],
    ["assembling", "Finishing…"],
  ] as const)("the %s stage reads %s", (stage, text) => {
    render(cards([transcribing("a1", { progress: { stage, partsDone: 0 } })]));
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("says nothing about the stage when there is neither progress nor a length", () => {
    const { container } = render(cards([transcribing("a1", {})]));
    expect(container.querySelector("p.mt-0\\.5")).toBeNull();
  });

  it("says that the page updates itself and never promises a notification (D39)", () => {
    const { container } = render(cards([transcribing("a1", {})]));
    expect(
      screen.getByText(
        "This updates by itself. You can leave this page; transcription carries on."
      )
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/We.ll tell you/i);
    expect(container.textContent).not.toMatch(/notes meanwhile/i);
  });

  it("does not pulse (AC-X12)", () => {
    const { container } = render(cards([transcribing("a1", {})]));
    expect(container.innerHTML).not.toMatch(/pulse|animate-/);
  });

  it("works from the list row alone when the job is not known (a fixture without it)", () => {
    render(cards([transcribing("a1", null, 55)]));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      "55"
    );
  });

  it("is not a card for a dictation, a finished hearing or a failed one", () => {
    const items = [
      recording("recording:done"),
      { ...recording("recording:d1"), source: "dictation" as const },
      failed("f1", "x"),
    ];
    expect(transcribingItems(items)).toEqual([]);
    expect(
      transcribingItems([
        { ...transcribing("x", {}), source: "dictation" as const },
      ])
    ).toEqual([]);
  });
});

// ─── needs attention ──────────────────────────────────────────────────────────

describe("a notice for each recording that could not be transcribed", () => {
  it("says it, gives the reason and links to the hearing with a full name", () => {
    render(cards([failed("f1", "The audio could not be read.")]));
    const section = screen.getByRole("region", {
      name: "Needs your attention",
    });
    expect(
      within(section).getByText(
        "PA/f1/2026: the recording couldn't be transcribed."
      )
    ).toBeTruthy();
    expect(
      within(section).getByText("The audio could not be read.")
    ).toBeTruthy();
    const link = within(section).getByRole("link", {
      name: "See what to do about PA/f1/2026",
    });
    expect(link.getAttribute("href")).toBe("/recording/jobs/f1");
    // The visible text is the short form; the rest is for readers.
    expect(link.querySelector(".sr-only")?.textContent).toBe(
      "about PA/f1/2026"
    );
    expect(link.textContent?.startsWith("See what to do")).toBe(true);
  });

  it("leaves the reason out when there is none", () => {
    const { container } = render(cards([failed("f1", null)]));
    expect(container.querySelectorAll("section p")).toHaveLength(1);
  });

  it("is page content, not an alert, and carries an icon that is hidden from readers", () => {
    const { container } = render(cards([failed("f1", "x")]));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
  });

  it("is only for recordings that need attention", () => {
    expect(
      attentionItems([
        failed("f1", null),
        recording("recording:ok"),
        { ...failed("f2", null), source: "dictation" as const },
      ]).map((item) => item.id)
    ).toEqual(["f1"]);
  });

  it("shows both kinds together, with unique ids and named controls", () => {
    const { container } = render(
      cards([transcribing("a1", {}), failed("f1", "x")])
    );
    expectNoDuplicateIds(container);
    expectAccessibleNames(container);
  });
});

// ─── nothing to show ──────────────────────────────────────────────────────────

describe("with nothing in flight and nothing failed", () => {
  it("has no section at all, so no empty landmark", () => {
    render(cards([recording("recording:done")]));
    expect(
      screen.queryByRole("region", { name: "Needs your attention" })
    ).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

// ─── completion ───────────────────────────────────────────────────────────────

describe("when a transcribing recording finishes", () => {
  it("removes the card and announces it once, without moving focus", () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();

    const running = [transcribing("a1", {}), transcribing("b2", {})];
    const { rerender } = render(cards(running));
    const status = live();
    expect(status.textContent).toBe("");

    const finished = [
      recording("recording:a1", { status: "draft" }),
      running[1],
    ];
    rerender(cards(finished));
    expect(
      screen.queryByRole("progressbar", { name: /PA\/a1\/2026/ })
    ).toBeNull();
    expect(
      screen.getByRole("progressbar", { name: /PA\/b2\/2026/ })
    ).toBeTruthy();
    expect(live().textContent).toBe("PA/a1/2026 has finished transcribing.");
    expect(document.activeElement).toBe(button);

    // Another poll with the same data, and then the other one finishing: a1 is
    // not said again.
    rerender(cards([...finished]));
    expect(live().textContent).toBe("PA/a1/2026 has finished transcribing.");
    rerender(
      cards([
        recording("recording:a1"),
        recording("recording:b2", { status: "draft" }),
      ])
    );
    expect(live().textContent).toBe("PA/b2/2026 has finished transcribing.");
    button.remove();
  });

  it("does not announce a recording that fails, or one that was already finished on load", () => {
    const { rerender } = render(
      cards([transcribing("a1", {}), recording("recording:done")])
    );
    rerender(cards([failed("a1", "x"), recording("recording:done")]));
    expect(live().textContent).toBe("");
    expect(screen.getByRole("link", { name: /See what to do/ })).toBeTruthy();
  });

  it("does not announce one that disappeared from the list", () => {
    const { rerender } = render(cards([transcribing("a1", {})]));
    rerender(cards([]));
    expect(live().textContent).toBe("");
  });

  it("has the status element on the page from the start so a change is announced", () => {
    render(cards([]));
    expect(live()).toBeTruthy();
  });
});

// ─── the summary and the live row ─────────────────────────────────────────────

describe("transcribingSummary", () => {
  it("leaves the time parts out until the client has a clock", () => {
    const item = transcribing("a1", { audioDurationSeconds: 3000 });
    expect(transcribingSummary(item, null)).toEqual({
      percent: undefined,
      estimate: null,
      stage: "Transcribing 50m of audio",
    });
  });

  it("counts the estimate from when transcription went to Azure, not from the upload", () => {
    const item = transcribing("a1", {
      uploadedAt: secondsAgo(3600),
      audioDurationSeconds: 3000,
      progress: {
        stage: "transcribing",
        partsDone: 0,
        submittedAt: secondsAgo(60),
      },
    });
    expect(transcribingSummary(item, new Date(NOW)).estimate).toBe(
      "about 9m left"
    );
  });
});

describe("the list row of a recording in flight", () => {
  const day = (status: JobStatus, n: number, over = {}) => ({
    jobId: `job-${n}`,
    dayNumber: n,
    hearingDate: `2026-12-0${n}`,
    audioFileName: `day${n}.mp3`,
    status,
    progressPercent: 40,
    uploadedAt: `2026-12-0${n}T18:00:00Z`,
    ...over,
  });
  const summary = (days: ReturnType<typeof day>[]): HearingSummary =>
    ({
      id: "h1",
      caseReference: "PA/01234/2026",
      tribunal: "IAC",
      status: "processing",
      dayCount: days.length,
      daysComplete: 0,
      daysFailed: 0,
      days,
    }) as unknown as HearingSummary;

  it("carries the upload time, the audio length and the stage", () => {
    const progress: JobStageProgress = { stage: "preparing", partsDone: 0 };
    const item = recordingItem({
      row: hearingRow(
        summary([
          day("PROCESSING", 1, { audioDurationSeconds: 1800, progress }),
        ])
      ),
      updatedAt: null,
    });
    expect(item.recording.job).toEqual({
      uploadedAt: "2026-12-01T18:00:00Z",
      audioDurationSeconds: 1800,
      progress,
    });
  });

  it("is the day in progress for a hearing of several days", () => {
    const item = recordingItem({
      row: hearingRow(
        summary([
          day("COMPLETED", 1, { audioDurationSeconds: 100 }),
          day("PROCESSING", 2, { audioDurationSeconds: 7200 }),
        ])
      ),
      updatedAt: null,
    });
    expect(item.recording.job?.audioDurationSeconds).toBe(7200);
    expect(item.recording.job?.uploadedAt).toBe("2026-12-02T18:00:00Z");
  });

  it("is absent once the recording has finished", () => {
    const item = recordingItem({
      row: hearingRow(summary([day("COMPLETED", 1)])),
      updatedAt: null,
    });
    expect(item.recording).not.toHaveProperty("job");
  });
});

// ─── polling ──────────────────────────────────────────────────────────────────

describe("polling (the existing hook, which the cards rely on)", () => {
  const body = (status: JobStatus) => ({
    hearings: [
      {
        id: "h1",
        caseReference: "PA/1/2026",
        tribunal: "IAC",
        status: "processing",
        dayCount: 1,
        daysComplete: 0,
        daysFailed: 0,
        days: [
          {
            jobId: "j1",
            dayNumber: 1,
            hearingDate: "2026-12-01",
            audioFileName: "a.mp3",
            status,
            progressPercent: 50,
            uploadedAt: "2026-12-01T18:00:00Z",
          },
        ],
      },
    ],
  });

  async function settle(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it("fetches every 5 s while a recording is in flight and stops when none is", async () => {
    recordingFetch.mockImplementation(async () => ({
      ok: true,
      json: async () =>
        body(recordingFetch.mock.calls.length < 3 ? "PROCESSING" : "COMPLETED"),
    }));
    renderHook(() => useRecordingHearings(true));
    await settle(0);
    expect(recordingFetch).toHaveBeenCalledTimes(1);

    await settle(RECORDING_POLL_INTERVAL_MS);
    expect(recordingFetch).toHaveBeenCalledTimes(2);
    await settle(RECORDING_POLL_INTERVAL_MS);
    expect(recordingFetch).toHaveBeenCalledTimes(3);

    // The third answer was Completed: nothing is in flight, so no more calls.
    await settle(RECORDING_POLL_INTERVAL_MS * 4);
    expect(recordingFetch).toHaveBeenCalledTimes(3);
  });
});

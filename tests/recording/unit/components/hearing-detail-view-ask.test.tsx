import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import type { TranscriptionJob } from "@/lib/recording/types";
import { FeedbackProvider } from "@/providers/feedback";
import {
  answerAsItComes,
  answerResponse,
  apiSource,
  fakeMediaQueries,
} from "../ask-fixtures";
import { hearingOf } from "../hearing-fixtures";

let ask = true;
let reports = false;
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useHearingAssistant: () => ask,
  useFeedbackReports: () => reports,
}));

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/recording/audio-duration", () => ({
  readAudioDurationSeconds: vi.fn().mockResolvedValue(undefined),
}));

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
        text: `Opened on ${id}.`,
        startTime: 3,
        duration: 5,
      },
      {
        id: `${id}-s2`,
        speaker: "Appellant",
        speakerColor: "#111111",
        text: `Answered on ${id}.`,
        startTime: 20,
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
  };
}

const TWO_DAYS = () => hearingOf([job("day-1"), job("day-2")]);

let fetchMock: ReturnType<typeof vi.fn>;
let answer: () => Response;

const audioOf = (container: HTMLElement) =>
  container.querySelector("audio") as HTMLAudioElement;

function loadAudio(container: HTMLElement) {
  const audio = audioOf(container);
  Object.defineProperty(audio, "duration", { value: 600, configurable: true });
  fireEvent(audio, new Event("loadedmetadata"));
}

const rowOf = (segmentId: string) =>
  document.getElementById(segmentId) as HTMLElement;

// jsdom does not play: each <audio> here plays and pauses as it is told.
function playAudio() {
  const playing = new WeakSet<HTMLMediaElement>();
  const spies = [
    vi
      .spyOn(HTMLMediaElement.prototype, "paused", "get")
      .mockImplementation(function (this: HTMLMediaElement) {
        return !playing.has(this);
      }),
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
      this: HTMLMediaElement
    ) {
      if (!playing.has(this)) {
        playing.add(this);
        this.dispatchEvent(new Event("play"));
      }
      return Promise.resolve();
    }),
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement
    ) {
      if (playing.delete(this)) this.dispatchEvent(new Event("pause"));
    }),
  ];
  return {
    playing: (audio: HTMLMediaElement) => playing.has(audio),
    restore: () => {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

async function askAbout(question: string) {
  const box = screen.getByRole("textbox", {
    name: "Your question about this hearing",
  });
  fireEvent.change(box, { target: { value: question } });
  await act(async () => {
    fireEvent.keyDown(box, { key: "Enter" });
  });
  await screen.findByRole("heading", { name: /^\d+ sources?$/ });
}

async function followUp(question: string) {
  const box = screen.getByRole("textbox", {
    name: "Your question about this hearing",
  });
  fireEvent.change(box, { target: { value: question } });
  await act(async () => {
    fireEvent.keyDown(box, { key: "Enter" });
  });
  return screen
    .getByRole("heading", { name: `You asked: ${question}` })
    .closest("section") as HTMLElement;
}

function withoutTranscript(id: string): TranscriptionJob {
  return {
    ...job(id),
    segments: undefined,
    accuracy: undefined,
    lowConfidenceSegments: undefined,
  };
}

function transcriptLater(id: string): () => Promise<void> {
  let land: () => void = () => undefined;
  const landed = new Promise<void>((resolve) => {
    land = resolve;
  });
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/ask")) return answer();
    await landed;
    return {
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: job(id) }),
    };
  });
  return () => act(async () => land());
}

const asked = () =>
  fetchMock.mock.calls.filter(([input]) => String(input).endsWith("/ask"));

beforeEach(() => {
  reports = false;
  ask = true;
  fakeMediaQueries({ "(min-width: 1280px)": true });
  answer = () => answerResponse(["Opened [1]."], [apiSource(1)]);
  fetchMock = vi.fn(async (input: RequestInfo | URL) =>
    String(input).endsWith("/ask")
      ? answer()
      : { ok: true, status: 200, json: () => Promise.resolve({}) }
  );
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty("--ask-width");
});

describe("Ask on a hearing's page", () => {
  it("isn't there while hearing_assistant is off", () => {
    ask = false;

    render(<HearingDetailView initialHearing={TWO_DAYS()} />);

    expect(screen.queryByText("Ask about this hearing")).toBeNull();
  });

  it("is beside the hearing while it's on, about this hearing", async () => {
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);

    const panel = screen.getByRole("complementary", {
      name: "Ask about this hearing",
    });
    expect(panel.textContent).toContain(
      "Answers come only from the transcript of PA/00001/2026."
    );

    await askAbout("What was opened?");

    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe(
      "/api/hearings/day-1/ask"
    );
  });

  it("goes to a passage of another day: the player and the sidebar on that day, the passage in view and marked, not playing", async () => {
    answer = () =>
      answerResponse(
        ["Answered [4]."],
        [
          apiSource(4, {
            day_id: "day-2",
            segment_id: "day-2-s2",
            start_time: 20,
            speaker: "Appellant",
          }),
        ]
      );
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      await askAbout("What was answered?");

      fireEvent.click(
        screen.getByRole("button", { name: "Go to passage at 0:20 (source 1)" })
      );

      expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-2");
      expect(screen.getByText("Day 2", { selector: "aside p" })).toBeDefined();
      loadAudio(container);
      expect(audioOf(container).currentTime).toBe(20);
      expect(audio.playing(audioOf(container))).toBe(false);
      await waitFor(() =>
        expect(within(rowOf("day-2-s2")).getByText("From Ask")).toBeDefined()
      );
      expect(screen.getAllByText("From Ask")).toHaveLength(1);
      expect(
        vi.mocked(Element.prototype.scrollIntoView).mock.contexts
      ).toContain(rowOf("day-2-s2"));
    } finally {
      audio.restore();
    }
  });

  it("plays from a passage of the day being played at once", async () => {
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was opened?");

      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );

      expect(audioOf(container).currentTime).toBe(3);
      expect(audio.playing(audioOf(container))).toBe(true);
      expect(within(rowOf("day-1-s1")).getByText("From Ask")).toBeDefined();
    } finally {
      audio.restore();
    }
  });

  it("plays from a passage of another day once that day's audio loads", async () => {
    answer = () =>
      answerResponse(
        ["Answered [2]."],
        [
          apiSource(2, {
            day_id: "day-2",
            segment_id: "day-2-s2",
            start_time: 20,
          }),
        ]
      );
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was answered?");

      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:20 (source 1)" })
      );
      expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-2");
      loadAudio(container);

      expect(audioOf(container).currentTime).toBe(20);
      await waitFor(() => expect(audio.playing(audioOf(container))).toBe(true));
    } finally {
      audio.restore();
    }
  });

  it("plays from a passage asked for before a one-day hearing's transcript has loaded", async () => {
    answer = () =>
      answerResponse(
        ["Answered [2]."],
        [apiSource(2, { segment_id: "day-1-s2", start_time: 20 })]
      );
    const land = transcriptLater("day-1");
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView
          initialHearing={hearingOf([withoutTranscript("day-1")])}
        />
      );
      await askAbout("What was answered?");

      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:20 (source 1)" })
      );
      await land();
      loadAudio(container);

      expect(audioOf(container).currentTime).toBe(20);
      expect(audio.playing(audioOf(container))).toBe(true);
    } finally {
      audio.restore();
    }
  });

  it.each([
    {
      way: "Play on a source",
      play: async () => {
        await askAbout("What was opened?");
        fireEvent.click(
          screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
        );
      },
      end: 8,
    },
    {
      way: 'a question starting "play"',
      play: () => askAbout("Play the opening"),
      end: 8,
    },
    {
      way: '"play that"',
      play: async () => {
        await askAbout("What was opened?");
        await followUp("play that");
      },
      end: 8,
    },
    {
      way: '"play his answer"',
      play: async () => {
        await askAbout("What was opened?");
        fireEvent.click(
          screen.getByRole("button", {
            name: "Go to passage at 0:03 (source 1)",
          })
        );
        await followUp("Play his answer");
      },
      end: 25,
    },
  ])("plays just the passage for $way, then stops", async ({ play, end }) => {
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await play();
      const player = audioOf(container);
      await waitFor(() => expect(audio.playing(player)).toBe(true));

      player.currentTime = end - 1;
      fireEvent(player, new Event("timeupdate"));
      expect(audio.playing(player)).toBe(true);
      player.currentTime = end;
      fireEvent(player, new Event("timeupdate"));

      expect(audio.playing(player)).toBe(false);
    } finally {
      audio.restore();
    }
  });

  it("plays just a passage of another day once that day's audio loads, then stops", async () => {
    answer = () =>
      answerResponse(
        ["Answered [2]."],
        [
          apiSource(2, {
            day_id: "day-2",
            segment_id: "day-2-s2",
            start_time: 20,
          }),
        ]
      );
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was answered?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:20 (source 1)" })
      );
      loadAudio(container);
      const player = audioOf(container);
      await waitFor(() => expect(audio.playing(player)).toBe(true));

      player.currentTime = 25;
      fireEvent(player, new Event("timeupdate"));

      expect(audio.playing(player)).toBe(false);
    } finally {
      audio.restore();
    }
  });

  it("stops at the passage's end after the judge pauses it and plays it again", async () => {
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );
      fireEvent.click(screen.getByRole("button", { name: "Pause" }));
      fireEvent.click(screen.getByRole("button", { name: "Play" }));
      const player = audioOf(container);
      expect(audio.playing(player)).toBe(true);

      player.currentTime = 8;
      fireEvent(player, new Event("timeupdate"));

      expect(audio.playing(player)).toBe(false);
    } finally {
      audio.restore();
    }
  });

  it.each([
    [
      "skips on in the player",
      () =>
        fireEvent.click(
          screen.getByRole("button", { name: "Skip forward 10 seconds" })
        ),
    ],
    [
      "goes to another place in the transcript",
      () =>
        fireEvent.click(
          within(rowOf("day-1-s2")).getByRole("button", { name: "0:20" })
        ),
    ],
    [
      "goes to the passage from Ask without playing it",
      () =>
        fireEvent.click(
          screen.getByRole("button", {
            name: "Go to passage at 0:03 (source 1)",
          })
        ),
    ],
  ])("plays on past the passage once the judge %s", async (_, move) => {
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );

      move();
      const player = audioOf(container);
      player.currentTime = 8;
      fireEvent(player, new Event("timeupdate"));

      expect(audio.playing(player)).toBe(true);
    } finally {
      audio.restore();
    }
  });

  it("stops when the passage ends, not at the next timeupdate after it", async () => {
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );
      vi.useFakeTimers();
      const player = audioOf(container);

      player.currentTime = 7.8;
      fireEvent(player, new Event("timeupdate"));
      expect(audio.playing(player)).toBe(true);
      player.currentTime = 8;
      act(() => {
        vi.advanceTimersByTime(200);
      });

      expect(audio.playing(player)).toBe(false);
    } finally {
      vi.useRealTimers();
      audio.restore();
    }
  });

  it("times the stop in the time the judge hears at a faster speed", async () => {
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );
      fireEvent.change(
        screen.getByRole("combobox", { name: "Playback speed" }),
        { target: { value: "2" } }
      );
      vi.useFakeTimers();
      const player = audioOf(container);

      player.currentTime = 7.5;
      fireEvent(player, new Event("timeupdate"));
      player.currentTime = 8;
      act(() => {
        vi.advanceTimersByTime(250);
      });

      expect(audio.playing(player)).toBe(false);
    } finally {
      vi.useRealTimers();
      audio.restore();
    }
  });

  it.each([
    [
      "still stops at the passage's end when the judge picks its day to show while it loads",
      () =>
        fireEvent.change(screen.getByRole("combobox", { name: "Show" }), {
          target: { value: "day-2" },
        }),
      { from: 3, end: 8, stops: true },
    ],
    [
      "plays on from another passage the judge goes to while the day loads",
      () =>
        fireEvent.click(
          screen.getByRole("button", {
            name: "Go to passage at 0:20 (source 2)",
          })
        ),
      { from: 20, end: 25, stops: false },
    ],
  ])("%s", async (_, move, { from, end, stops }) => {
    const onDay2 = { day_id: "day-2", speaker: "Appellant" };
    answer = () =>
      answerResponse(
        ["Opened [1], then answered [2]."],
        [
          apiSource(1, { ...onDay2, segment_id: "day-2-s1", start_time: 3 }),
          apiSource(2, { ...onDay2, segment_id: "day-2-s2", start_time: 20 }),
        ]
      );
    const land = transcriptLater("day-2");
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView
          initialHearing={hearingOf([job("day-1"), withoutTranscript("day-2")])}
        />
      );
      loadAudio(container);
      await askAbout("What was said?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );

      move();
      await land();
      loadAudio(container);
      const player = audioOf(container);
      expect(player.currentTime).toBe(from);
      await waitFor(() => expect(audio.playing(player)).toBe(true));
      player.currentTime = end;
      fireEvent(player, new Event("timeupdate"));

      expect(audio.playing(player)).toBe(!stops);
    } finally {
      audio.restore();
    }
  });

  it.each([
    Number.NaN,
    0,
  ])("plays on from a passage with no end to stop at (a length of %s)", async (duration) => {
    const day = job("day-1");
    const [opened, answered] = day.segments ?? [];
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView
          initialHearing={hearingOf([
            { ...day, segments: [{ ...opened, duration }, answered] },
          ])}
        />
      );
      loadAudio(container);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );
      const player = audioOf(container);

      player.currentTime = 4;
      fireEvent(player, new Event("timeupdate"));

      expect(audio.playing(player)).toBe(true);
    } finally {
      audio.restore();
    }
  });

  it("goes to the latest passage asked for while that day's transcript loads", async () => {
    const onDay2 = { day_id: "day-2", speaker: "Appellant" };
    answer = () =>
      answerResponse(
        ["Opened [1], then answered [2]."],
        [
          apiSource(1, { ...onDay2, segment_id: "day-2-s1", start_time: 3 }),
          apiSource(2, { ...onDay2, segment_id: "day-2-s2", start_time: 20 }),
        ]
      );
    const land = transcriptLater("day-2");
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1"), withoutTranscript("day-2")])}
      />
    );
    await askAbout("What was said?");

    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:20 (source 2)" })
    );
    await land();
    loadAudio(container);

    expect(audioOf(container).currentTime).toBe(20);
  });

  it.each([
    ["plays the break it was asked to when the judge has stayed", null, 3],
    [
      "stays at the place the judge has gone to since asking to play the break",
      () =>
        fireEvent.click(
          within(rowOf("day-1-s2")).getByRole("button", { name: "0:20" })
        ),
      20,
    ],
    [
      "stays on the day the judge has chosen since asking to play the break",
      () =>
        fireEvent.change(screen.getByRole("combobox", { name: "Show" }), {
          target: { value: "day-2" },
        }),
      0,
    ],
  ])("%s", async (_, go, time) => {
    const coming = answerAsItComes();
    answer = () => coming.response;
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await followUp("Play the break");

      go?.();
      await act(async () => {
        coming.say({ type: "text", text: "Opened [1]." });
        coming.say({ type: "sources", sources: [apiSource(1)] });
        coming.say({ type: "done" });
      });
      await screen.findByRole("heading", { name: "1 source" });
      loadAudio(container);

      expect(audioOf(container).currentTime).toBe(time);
      expect(audio.playing(audioOf(container))).toBe(go === null);
      expect(screen.queryAllByText("From Ask")).toHaveLength(go ? 0 : 1);
    } finally {
      audio.restore();
    }
  });

  it("marks the passage that holds a cited time when the cited one has since been combined into another", async () => {
    answer = () =>
      answerResponse(
        ["Opened [1]."],
        [apiSource(1, { segment_id: "combined-away", start_time: 5 })]
      );
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);
    await askAbout("What was opened?");

    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:05 (source 1)" })
    );

    await waitFor(() =>
      expect(within(rowOf("day-1-s1")).getByText("From Ask")).toBeDefined()
    );
  });

  it("goes to the same passage again, in view again", async () => {
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);
    await askAbout("What was opened?");
    const goTo = screen.getByRole("button", {
      name: "Go to passage at 0:03 (source 1)",
    });
    const scrolledToRow = () =>
      vi
        .mocked(Element.prototype.scrollIntoView)
        .mock.contexts.filter((context) => context === rowOf("day-1-s1"))
        .length;

    fireEvent.click(goTo);
    await waitFor(() => expect(scrolledToRow()).toBe(1));
    fireEvent.click(goTo);

    await waitFor(() => expect(scrolledToRow()).toBe(2));
  });

  it("brings the passage into view once, not again as the page changes", async () => {
    const { container } = render(
      <HearingDetailView initialHearing={TWO_DAYS()} />
    );
    await askAbout("What was opened?");
    const scrolledToRow = () =>
      vi
        .mocked(Element.prototype.scrollIntoView)
        .mock.contexts.filter((context) => context === rowOf("day-1-s1"))
        .length;
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
    );
    await waitFor(() => expect(scrolledToRow()).toBe(1));

    const audio = audioOf(container);
    audio.currentTime = 9;
    fireEvent(audio, new Event("timeupdate"));

    await waitFor(() =>
      expect(screen.getAllByText("0:09").length).toBeGreaterThan(0)
    );
    expect(scrolledToRow()).toBe(1);
  });

  it("does nothing for a passage of a day the page doesn't have", async () => {
    answer = () =>
      answerResponse(
        ["Opened [1]."],
        [apiSource(1, { day_id: "a-deleted-day", segment_id: "x" })]
      );
    const { container } = render(
      <HearingDetailView initialHearing={TWO_DAYS()} />
    );
    await askAbout("What was opened?");

    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
    );

    expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-1");
    expect(screen.queryByText("From Ask")).toBeNull();
    expect(
      screen.getByText(/^That passage isn't in this hearing now/)
    ).toBeDefined();
  });

  it("says it's showing, not playing, a passage of the day whose audio failed", async () => {
    const { container } = render(
      <HearingDetailView initialHearing={TWO_DAYS()} />
    );
    await askAbout("What was opened?");
    fireEvent(audioOf(container), new Event("error"));

    fireEvent.click(
      screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
    );

    expect(screen.getByText(/^Showing Speaker 1 at 0:03/)).toBeDefined();
  });

  it("takes the From Ask mark away when a new conversation starts", async () => {
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);
    await askAbout("What was opened?");
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
    );
    await waitFor(() =>
      expect(within(rowOf("day-1-s1")).getByText("From Ask")).toBeDefined()
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Start a new conversation" })
    );

    expect(screen.queryByText("From Ask")).toBeNull();
  });

  it("doesn't take the judge back to a passage still loading once they've gone somewhere else", async () => {
    answer = () =>
      answerResponse(
        ["Answered [4]."],
        [
          apiSource(4, {
            day_id: "day-2",
            segment_id: "day-2-s2",
            start_time: 20,
            speaker: "Appellant",
          }),
        ]
      );
    let landDay2: () => void = () => undefined;
    const day2Lands = new Promise<void>((resolve) => {
      landDay2 = () => resolve();
    });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/ask")) return answer();
      if (url === "/api/jobs/day-2") {
        await day2Lands;
        return {
          ok: true,
          status: 200,
          json: () => Promise.resolve({ job: job("day-2") }),
        };
      }
      return { ok: true, status: 200, json: () => Promise.resolve({}) };
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1"),
          {
            ...job("day-2"),
            segments: undefined,
            accuracy: undefined,
            lowConfidenceSegments: undefined,
          },
        ])}
      />
    );
    await askAbout("What was answered?");
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:20 (source 1)" })
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/jobs/day-2",
        expect.anything()
      )
    );

    fireEvent.click(
      within(rowOf("day-1-s1")).getByRole("button", { name: "0:03" })
    );
    await act(async () => landDay2());

    await waitFor(() =>
      expect(within(rowOf("day-2-s2")).getByText("From Ask")).toBeDefined()
    );
    expect(
      vi.mocked(Element.prototype.scrollIntoView).mock.contexts
    ).not.toContain(rowOf("day-2-s2"));
  });

  it('plays the answer to the passage just shown for "play his answer": what the next speaker said, from the page\'s transcript', async () => {
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      loadAudio(container);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Play from 0:03 (source 1)" })
      );

      const followed = await followUp("Play his answer");

      expect(audioOf(container).currentTime).toBe(20);
      expect(audio.playing(audioOf(container))).toBe(true);
      await waitFor(() =>
        expect(within(rowOf("day-1-s2")).getByText("From Ask")).toBeDefined()
      );
      expect(followed.textContent).toContain("Playing Appellant at 0:20");
      expect(followed.textContent).toContain("Answered on day-1.");
      expect(followed.textContent).not.toContain("Check words");
      expect(asked()).toHaveLength(1);
    } finally {
      audio.restore();
    }
  });

  it('says it\'s showing, not playing, for "play that" on a day whose audio failed while another is in the player', async () => {
    answer = () =>
      answerResponse(
        ["Answered [4]."],
        [
          apiSource(4, {
            day_id: "day-2",
            segment_id: "day-2-s2",
            start_time: 20,
            speaker: "Appellant",
          }),
        ]
      );
    const audio = playAudio();
    try {
      const { container } = render(
        <HearingDetailView initialHearing={TWO_DAYS()} />
      );
      const day = (n: number) =>
        screen.getByRole("region", { name: new RegExp(`^Day ${n},`) });
      fireEvent.click(
        within(day(2)).getByRole("button", { name: "Listen to this day" })
      );
      fireEvent(audioOf(container), new Event("error"));
      fireEvent.click(
        within(day(1)).getByRole("button", { name: "Listen to this day" })
      );
      await askAbout("What was answered?");

      const followed = await followUp("play that");

      expect(followed.textContent).toContain("Here is Appellant at 0:20");
      expect(followed.textContent).not.toContain("Playing");
      expect(audio.playing(audioOf(container))).toBe(false);
    } finally {
      audio.restore();
    }
  });

  it('says that day is still loading for "play his answer" while the transcript search loads it', async () => {
    answer = () =>
      answerResponse(
        ["Opened [4]."],
        [
          apiSource(4, {
            day_id: "day-2",
            segment_id: "day-2-s1",
            start_time: 3,
            speaker: "Judge",
          }),
        ]
      );
    let landDay2: () => void = () => undefined;
    const day2Lands = new Promise<void>((resolve) => {
      landDay2 = () => resolve();
    });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/ask")) return answer();
      if (url === "/api/jobs/day-2") {
        await day2Lands;
        return {
          ok: true,
          status: 200,
          json: () => Promise.resolve({ job: job("day-2") }),
        };
      }
      return { ok: true, status: 200, json: () => Promise.resolve({}) };
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1"),
          {
            ...job("day-2"),
            segments: undefined,
            accuracy: undefined,
            lowConfidenceSegments: undefined,
          },
        ])}
      />
    );
    await askAbout("What was opened?");
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search the transcript" }),
      { target: { value: "Answered" } }
    );
    fireEvent.submit(screen.getByRole("search", { name: "Transcript" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/jobs/day-2",
        expect.anything()
      )
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
    );
    const box = screen.getByRole("textbox", {
      name: "Your question about this hearing",
    });

    fireEvent.change(box, { target: { value: "Play his answer" } });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });

    const describedBy = (box.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "");
    expect(
      describedBy.some((text) =>
        text.includes("That day's transcript is still loading.")
      )
    ).toBe(true);
    await act(async () => landDay2());
  });

  it("gives the answer to a passage as the page shows it, corrected", async () => {
    const hearing = TWO_DAYS();
    hearing.days[0].segments = hearing.days[0].segments?.map((segment) =>
      segment.id === "day-1-s2"
        ? { ...segment, correctedText: "Answered, as corrected, on day-1." }
        : segment
    );
    const audio = playAudio();
    try {
      render(<HearingDetailView initialHearing={hearing} />);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
      );

      const followed = await followUp("Play his answer");

      expect(followed.textContent).toContain(
        "Answered, as corrected, on day-1."
      );
      expect(followed.textContent).not.toContain("Answered on day-1.");
    } finally {
      audio.restore();
    }
  });

  it("says the answer to a passage has words to check as the page marks them", async () => {
    const hearing = TWO_DAYS();
    hearing.days[0].lowConfidenceSegments = [
      {
        speaker: "Appellant",
        speakerColor: "#111111",
        confidence: 50,
        startTime: 20,
        jobId: "day-1",
      },
    ];
    const audio = playAudio();
    try {
      render(<HearingDetailView initialHearing={hearing} />);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
      );

      const followed = await followUp("Play his answer");

      expect(followed.textContent).toContain("Check words");
      expect(followed.textContent).toContain("Answered on day-1.");
    } finally {
      audio.restore();
    }
  });

  it.each([
    false,
    true,
  ])("says an answer has words to check while the page underlines one, until it's accepted (%s)", async (accepted) => {
    const hearing = TWO_DAYS();
    hearing.days[0].segments = hearing.days[0].segments?.map((segment) =>
      segment.id === "day-1-s2"
        ? {
            ...segment,
            words: [
              { text: "answered", startTime: 20, endTime: 21, confidence: 0.5 },
            ],
            accepted,
          }
        : segment
    );
    hearing.days[0].lowConfidenceSegments = [];
    const audio = playAudio();
    try {
      render(<HearingDetailView initialHearing={hearing} />);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
      );

      const followed = await followUp("Play his answer");

      expect(followed.textContent).toContain("Answered on day-1.");
      expect(followed.textContent?.includes("Check words")).toBe(!accepted);
    } finally {
      audio.restore();
    }
  });

  it("finds the answer past the same speaker going on and any announcement", async () => {
    const hearing = TWO_DAYS();
    const [opened, answered] = hearing.days[0].segments ?? [];
    hearing.days[0].segments = [
      opened,
      {
        ...opened,
        id: "day-1-s1b",
        text: "And went on.",
        startTime: 9,
        duration: 3,
      },
      {
        id: "day-1-a1",
        kind: "announcement",
        speaker: "Usher",
        speakerColor: "#222222",
        text: "All rise.",
        startTime: 13,
        duration: 2,
      },
      answered,
    ];
    const audio = playAudio();
    try {
      render(<HearingDetailView initialHearing={hearing} />);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Go to passage at 0:03 (source 1)" })
      );

      const followed = await followUp("Play his answer");

      expect(followed.textContent).toContain("Answered on day-1.");
    } finally {
      audio.restore();
    }
  });

  it("says the answer to a passage can't be found yet while its day's transcript is loading", async () => {
    const hearing = TWO_DAYS();
    hearing.days[1].segments = undefined;
    answer = () =>
      answerResponse(
        ["Opened [1]."],
        [apiSource(1, { day_id: "day-2", segment_id: "day-2-s1" })]
      );
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/ask")) return answer();
      if (url.endsWith("/api/jobs/day-2")) return new Promise(() => undefined);
      return { ok: true, status: 200, json: () => Promise.resolve({}) };
    });
    render(<HearingDetailView initialHearing={hearing} />);
    await askAbout("What was opened?");
    fireEvent.click(
      screen.getByRole("button", { name: /^Go to passage at 0:03/ })
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).endsWith("/api/jobs/day-2")
        )
      ).toBe(true)
    );
    const box = screen.getByRole("textbox", {
      name: "Your question about this hearing",
    });

    fireEvent.change(box, { target: { value: "play his answer" } });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });

    expect(
      screen.getAllByText(
        "That day's transcript is still loading. Try again in a moment."
      )
    ).not.toHaveLength(0);
    expect(asked()).toHaveLength(1);
  });

  it("finds no answer to the last passage of a day", async () => {
    answer = () =>
      answerResponse(
        ["Answered [2]."],
        [apiSource(2, { segment_id: "day-1-s2", start_time: 20 })]
      );
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);
    await askAbout("What was answered?");
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 0:20 (source 1)" })
    );
    const box = screen.getByRole("textbox", {
      name: "Your question about this hearing",
    });

    fireEvent.change(box, { target: { value: "play his answer" } });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });

    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.getAllByText("The answer to that passage can't be found.")
    ).not.toHaveLength(0);
    expect(asked()).toHaveLength(1);
  });

  it("finds the answer to a passage combined into another since, from the section that holds its time", async () => {
    answer = () =>
      answerResponse(
        ["Opened [1]."],
        [apiSource(1, { segment_id: "day-1-gone", start_time: 4 })]
      );
    const audio = playAudio();
    try {
      render(<HearingDetailView initialHearing={TWO_DAYS()} />);
      await askAbout("What was opened?");
      fireEvent.click(
        screen.getByRole("button", { name: "Go to passage at 0:04 (source 1)" })
      );

      const followed = await followUp("Play her answer");

      expect(followed.textContent).toContain("Answered on day-1.");
    } finally {
      audio.restore();
    }
  });
});

describe("Report a problem under an answer, behind feedback_reports (DIAAT-537)", () => {
  const answered = () =>
    screen
      .getByRole("heading", { name: "You asked: What was opened?" })
      .closest("section") as HTMLElement;

  it("is offered while feedback_reports is on", async () => {
    reports = true;
    render(
      <FeedbackProvider webVersion={null}>
        <HearingDetailView initialHearing={TWO_DAYS()} />
      </FeedbackProvider>
    );
    await askAbout("What was opened?");

    expect(
      within(answered()).getByRole("button", { name: "Report a problem" })
    ).toBeTruthy();
  });

  it("isn't offered while feedback_reports is off, and Copy still is", async () => {
    render(
      <FeedbackProvider webVersion={null}>
        <HearingDetailView initialHearing={TWO_DAYS()} />
      </FeedbackProvider>
    );
    await askAbout("What was opened?");

    expect(
      within(answered()).getByRole("button", { name: "Copy" })
    ).toBeTruthy();
    expect(
      within(answered()).queryByRole("button", { name: "Report a problem" })
    ).toBeNull();
  });
});

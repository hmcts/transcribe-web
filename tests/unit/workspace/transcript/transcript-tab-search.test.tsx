import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAYS_KEPT_WHOLE } from "@/hooks/use-transcript-search";
import type {
  TranscriptionJob,
  TranscriptSegment,
  Word,
} from "@/lib/recording/types";
import {
  hearingOf,
  oneDayHearing,
} from "../../../recording/unit/hearing-fixtures";
import { askToDeleteDay, confirmDelete } from "./day-menu";
import { choosePassageItem } from "./passage-menu";
import { TranscriptTabInWorkspace as HearingDetailView } from "./render-tab";

let multiDay = false;
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => multiDay,
}));

function wordsOf(text: string, start: number): Word[] {
  return text.split(" ").map((word, i) => ({
    text: word.replace(/[.,?]/g, "").toLowerCase(),
    startTime: start + i,
    endTime: start + i + 0.8,
    confidence: 0.95,
  }));
}

function section(
  id: string,
  speaker: string,
  text: string,
  startTime: number,
  overrides: Partial<TranscriptSegment> = {}
): TranscriptSegment {
  return {
    id,
    speaker,
    speakerColor: "#000000",
    text,
    startTime,
    duration: 20,
    words: wordsOf(text, startTime),
    ...overrides,
  };
}

// "court" is said at 0:13 and at 1:12.
const DAY_1 = [
  section("d1-s1", "Judge", "Good morning, the court will now sit.", 10),
  section("d1-s2", "Counsel", "Thank you, madam.", 40),
  section("d1-s3", "Judge", "Is the court ready to begin?", 70),
];

// "court" is said once in each of `count` sections.
function courtSections(day: number, count: number): TranscriptSegment[] {
  return Array.from({ length: count }, (_, i) =>
    section(
      `d${day}-s${i}`,
      "Judge",
      `The court sat on day ${day}, part ${i}.`,
      10 * i
    )
  );
}

// "court" is said at 0:24.
function courtDay(n: number): TranscriptSegment[] {
  return [
    section(`d${n}-s1`, "Judge", `We are back in court on day ${n}.`, 20),
  ];
}

function job(
  id: string,
  segments?: TranscriptSegment[],
  overrides: Partial<TranscriptionJob> = {}
): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    segments,
    accuracy: segments && {
      confidenceScore: 90,
      wordsTranscribed: 30,
      lowConfidenceCount: 0,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
    ...overrides,
  };
}

function respond(body: unknown, status = 200) {
  return { ok: status < 400, status, json: () => Promise.resolve(body) };
}

let fetchMock: ReturnType<typeof vi.fn>;
let jobs: Record<string, TranscriptionJob | number>;
let gates: Record<string, Promise<void>>;

async function serveJobs(url: string) {
  const id = url.match(/^\/api\/jobs\/([^/?]+)$/)?.[1];
  if (!id) return respond({}, 404);
  await gates[id];
  const found = jobs[id];
  if (typeof found === "number") return respond({}, found);
  return found ? respond({ job: found }) : respond({}, 404);
}

beforeEach(() => {
  jobs = {};
  gates = {};
  fetchMock = vi.fn(serveJobs);
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  multiDay = false;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const jobReads = () =>
  fetchMock.mock.calls
    .map((call) => call[0] as string)
    .filter((url) => url.startsWith("/api/jobs/"));

const searchForm = () =>
  screen.getByRole("search", { name: "Search the transcript" });
const strip = () => searchForm().parentElement as HTMLElement;
const searchField = () =>
  screen.getByRole<HTMLInputElement>("searchbox", {
    name: "Search the transcript",
  });
// The strip's Previous, Next and Clear say what they act on to a screen reader.
const STRIP_NAMES: Record<string, string> = {
  Previous: "Previous result",
  Next: "Next result",
  Clear: "Clear search",
};
const stripButton = (name: string) =>
  within(searchForm()).getByRole("button", { name: STRIP_NAMES[name] ?? name });
const count = (text: string) => within(searchForm()).getByText(text);
const announced = () => within(strip()).getByRole("status").textContent?.trim();
const transcriptMarks = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-day-id] mark"));
const currentMark = () =>
  document.querySelector<HTMLElement>("mark[data-search-current]");
const currentDay = () =>
  currentMark()?.closest("[data-day-id]")?.getAttribute("data-day-id");
const drawnDays = () =>
  Array.from(document.querySelectorAll("[data-day-id]")).map((list) =>
    list.getAttribute("data-day-id")
  );
const drawnDay = (id: string) =>
  document.querySelector(`[data-day-id="${id}"]`) as HTMLElement;
const dayHeading = (id: string) =>
  document.getElementById(`day-${id}-heading`)?.parentElement as HTMLElement;

function audioOf(container: HTMLElement) {
  return container.querySelector("audio") as HTMLAudioElement;
}

function loadAudio(container: HTMLElement) {
  const audio = audioOf(container);
  Object.defineProperty(audio, "duration", { value: 600, configurable: true });
  fireEvent(audio, new Event("loadedmetadata"));
}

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
  return () => {
    for (const spy of spies) spy.mockRestore();
  };
}

describe("searching a hearing of one day", () => {
  it("marks every match in the text as shown, and goes to the first in the text and the audio", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );

    await user.type(searchField(), "Court{Enter}");

    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());
    const marks = transcriptMarks();
    expect(marks.map((mark) => mark.textContent)).toEqual(["court", "court"]);
    expect(marks[0].closest('[id="d1-s1"]')).not.toBeNull();
    expect(marks[1].closest('[id="d1-s3"]')).not.toBeNull();
    expect(currentMark()).toBe(marks[0]);
    expect(
      vi
        .mocked(Element.prototype.scrollIntoView)
        .mock.contexts.some(
          (element) =>
            element instanceof HTMLElement &&
            element.matches("mark[data-search-current]")
        )
    ).toBe(true);
    loadAudio(container);
    // Two seconds before the word, so it is heard in its sentence.
    expect(audioOf(container).currentTime).toBe(11);
    expect(announced()).toBe("Result 1 of 2, 0:13, Judge");
  });

  it("jumps to the first result without smooth scrolling when the reader asks for less motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());
    const scrolls = vi.mocked(Element.prototype.scrollIntoView).mock.calls;
    expect(scrolls.length).toBeGreaterThan(0);
    for (const [options] of scrolls) {
      expect(options).toEqual({ behavior: "auto", block: "center" });
    }
  });

  it("steps through the results with Next and Previous, round from either end", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());
    loadAudio(container);

    await user.click(stripButton("Next"));
    expect(count("Result 2 of 2")).toBeDefined();
    expect(currentMark()).toBe(transcriptMarks()[1]);
    // Not before the start of the section it is in.
    expect(audioOf(container).currentTime).toBe(70);

    await user.click(stripButton("Next"));
    expect(count("Result 1 of 2")).toBeDefined();
    expect(currentMark()).toBe(transcriptMarks()[0]);

    await user.click(stripButton("Previous"));
    expect(count("Result 2 of 2")).toBeDefined();
  });

  it("searches again, from the first result, when Search is pressed again", async () => {
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );
    await user.type(searchField(), "th{Enter}");
    await waitFor(() => expect(count("Result 1 of 3")).toBeDefined());
    await user.click(stripButton("Next"));
    expect(count("Result 2 of 3")).toBeDefined();

    await user.click(stripButton("Search"));

    await waitFor(() => expect(count("Result 1 of 3")).toBeDefined());
    expect(announced()).toBe("Result 1 of 3, 0:12, Judge");
  });

  it("steps with Enter, and back with Shift+Enter, in the field", async () => {
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());

    await user.type(searchField(), "{Enter}");
    expect(count("Result 2 of 2")).toBeDefined();
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(count("Result 1 of 2")).toBeDefined();
  });

  it("removes the marks and the count when cleared", async () => {
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());

    await user.click(stripButton("Clear"));

    expect(transcriptMarks()).toHaveLength(0);
    expect(screen.queryByText(/^Result \d+ of/)).toBeNull();
    expect(searchField().value).toBe("");
  });

  it("asks for two letters or numbers, and marks nothing until it has them", async () => {
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );

    await user.type(searchField(), "a{Enter}");

    expect(count("Enter at least 2 letters or numbers.")).toBeDefined();
    expect(announced()).toBe("Enter at least 2 letters or numbers.");
    expect(transcriptMarks()).toHaveLength(0);
  });

  it("reads out the same words again when they are said again", async () => {
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );
    await user.type(searchField(), "madam{Enter}");
    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    const region = within(strip()).getByRole("status");
    const said = region.textContent;

    await user.click(stripButton("Next"));

    expect(region.textContent).not.toBe(said);
    expect(announced()).toBe("Result 1 of 1, 0:42, Counsel");
  });

  it("says when nothing is found", async () => {
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );

    await user.type(searchField(), "zebra{Enter}");

    expect(count("No results found for “zebra”.")).toBeDefined();
    await waitFor(() =>
      expect(announced()).toBe("No results found for “zebra”.")
    );
    expect(stripButton("Next").hasAttribute("disabled")).toBe(true);
  });

  it("searches the text as corrected, not as first transcribed", async () => {
    const user = userEvent.setup();
    const corrected = [
      section("d1-s1", "Judge", "Thank you, adam.", 10, {
        correctedText: "Thank you, madam, the café is closed.",
      }),
    ];
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(job("day-1", corrected))}
      />
    );

    await user.type(searchField(), "cafe{Enter}");
    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    expect(transcriptMarks().map((mark) => mark.textContent)).toEqual(["café"]);

    await user.clear(searchField());
    await user.type(searchField(), "adam{Enter}");
    expect(count("No results found for “adam”.")).toBeDefined();
  });

  it("goes to the first result of a new search that finds as many as the last", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <HearingDetailView initialHearing={oneDayHearing(job("day-1", DAY_1))} />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());
    await user.click(stripButton("Next"));
    expect(count("Result 2 of 2")).toBeDefined();

    await user.clear(searchField());
    await user.type(searchField(), "the{Enter}");

    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());
    expect(currentMark()?.textContent).toBe("the");
    expect(currentMark()?.closest('[id="d1-s1"]')).not.toBeNull();
    loadAudio(container);
    expect(audioOf(container).currentTime).toBe(10);
  });

  it("marks a match running out of a corrected phrase, and one after it, where they are shown", async () => {
    const user = userEvent.setup();
    const corrected = [
      section("d1-s1", "Judge", "The court will hear the appeal now.", 10, {
        wordCorrections: [
          { startWordIndex: 1, endWordIndex: 1, text: "tribunal" },
        ],
      }),
    ];
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(job("day-1", corrected))}
      />
    );

    await user.type(searchField(), "tribunal will{Enter}");
    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    expect(transcriptMarks().map((mark) => mark.textContent)).toEqual([
      "tribunal",
      " ",
      "will",
    ]);

    await user.clear(searchField());
    await user.type(searchField(), "appeal{Enter}");
    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    expect(transcriptMarks().map((mark) => mark.textContent)).toEqual([
      "appeal",
    ]);
  });
});

describe("the current result once the transcript has changed", () => {
  // "court" is said at 0:13, 0:41 and 1:12.
  const THREE_COURTS = [
    section("d1-s1", "Judge", "Good morning, the court will now sit.", 10),
    section("d1-s2", "Counsel", "The court has read the bundle.", 40),
    section("d1-s3", "Judge", "Is the court ready to begin?", 70),
  ];
  const row = (id: string) => document.getElementById(id) as HTMLElement;

  async function onTheSecondResult(user: ReturnType<typeof userEvent.setup>) {
    const view = render(
      <HearingDetailView
        initialHearing={oneDayHearing(job("day-1", THREE_COURTS))}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 3")).toBeDefined());
    await user.click(stripButton("Next"));
    expect(count("Result 2 of 3")).toBeDefined();
    return view;
  }

  async function correct(
    user: ReturnType<typeof userEvent.setup>,
    id: string,
    text: string,
    sections: TranscriptSegment[] = THREE_COURTS,
    dayId = "day-1"
  ) {
    const corrected = sections.map((s) =>
      s.id === id ? { ...s, correctedText: text } : s
    );
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "PATCH"
        ? respond({ job: job(dayId, corrected) })
        : serveJobs(url)
    );
    await choosePassageItem(user, row(id), "Edit section");
    const editor = screen.getByRole("textbox");
    await user.clear(editor);
    await user.type(editor, text);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(row(id).textContent).toContain(text));
    return corrected;
  }

  it.each([
    ["Next", "Result 2 of 2", "d1-s3", 70],
    ["Previous", "Result 1 of 2", "d1-s1", 11],
  ])("goes with %s to the result beside one corrected away", async (button, expected, id, seconds) => {
    const user = userEvent.setup();
    const { container } = await onTheSecondResult(user);

    await correct(user, "d1-s2", "The panel has read the bundle.");
    expect(count("2 results")).toBeDefined();
    expect(currentMark()).toBeNull();

    await user.click(stripButton(button));
    expect(count(expected)).toBeDefined();
    expect(currentMark()?.closest(`[id="${id}"]`)).not.toBeNull();
    loadAudio(container);
    expect(audioOf(container).currentTime).toBe(seconds);
  });

  // In d1-s2, "court" is at 46 and 73; cutting the greeting moves them to 4
  // and 31, both before where the first was.
  const GREETED = [
    section("d1-s1", "Judge", "Court is in session.", 5),
    section(
      "d1-s2",
      "Counsel",
      "Good morning, everyone, and welcome back. The court has read it, and the court will sit.",
      10
    ),
    section("d1-s3", "Judge", "Court rose.", 70),
  ];

  async function onAGreetedResult(
    user: ReturnType<typeof userEvent.setup>,
    nexts: number
  ) {
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(job("day-1", GREETED))}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    for (let step = 0; step < nexts; step += 1) {
      await user.click(stripButton("Next"));
    }
    expect(count(`Result ${nexts + 1} of 4`)).toBeDefined();
  }

  it("goes with Next to the next section's result once the current one's section is cut short", async () => {
    const user = userEvent.setup();
    await onAGreetedResult(user, 2);

    await correct(user, "d1-s2", "Agreed.", GREETED);
    expect(count("2 results")).toBeDefined();
    await user.click(stripButton("Next"));

    expect(count("Result 2 of 2")).toBeDefined();
    expect(currentMark()?.closest('[id="d1-s3"]')).not.toBeNull();
  });

  it("keeps the current result when its own section is cut before it, and goes with Next to the one after it", async () => {
    const user = userEvent.setup();
    await onAGreetedResult(user, 1);

    await correct(
      user,
      "d1-s2",
      "The court has read it, and the court will sit.",
      GREETED
    );
    expect(count("Result 2 of 4")).toBeDefined();
    await user.click(stripButton("Next"));

    expect(count("Result 3 of 4")).toBeDefined();
    expect(currentMark()?.closest('[id="d1-s2"]')).not.toBeNull();
  });

  it("keeps the current result when one save edits its section either side of it", async () => {
    const user = userEvent.setup();
    await onAGreetedResult(user, 1);

    await correct(
      user,
      "d1-s2",
      "Morning, everyone, and welcome back. The court has read it, and the court will now sit.",
      GREETED
    );

    expect(count("Result 2 of 4")).toBeDefined();
    expect(currentMark()?.closest('[id="d1-s2"]')).not.toBeNull();
  });

  it("goes with Previous to the last result in a combined section it cannot find the current one in, passing none", async () => {
    const user = userEvent.setup();
    const [first, second, third] = [
      section("d1-s1", "Judge", "Court is in session.", 5),
      section("d1-s2", "Counsel", "The court, the court will sit.", 10),
      section("d1-s3", "Judge", "Yes, the court rose.", 70),
    ];
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(job("day-1", [first, second, third]))}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    await user.click(stripButton("Previous"));
    expect(count("Result 4 of 4")).toBeDefined();
    // As the API combines a section with words corrected: rebuilt from its
    // words, without their punctuation.
    const combined = job("day-1", [
      first,
      {
        ...second,
        id: "d1-s23",
        text: `${second.text} ${third.text}`,
        words: [...(second.words ?? []), ...(third.words ?? [])],
        correctedText: "The court, the court will sit. right this court rose",
        duration: 70,
      },
    ]);
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST" ? respond({ job: combined }) : serveJobs(url)
    );
    await choosePassageItem(user, row("d1-s3"), "Combine with section above");
    await waitFor(() =>
      expect(document.getElementById("d1-s23")).not.toBeNull()
    );
    expect(count("4 results")).toBeDefined();

    await user.click(stripButton("Previous"));

    expect(count("Result 4 of 4")).toBeDefined();
    expect(currentMark()?.closest('[id="d1-s23"]')).not.toBeNull();
  });

  it("keeps the current result through edits to its own section either side of it, one at a time", async () => {
    const user = userEvent.setup();
    await onAGreetedResult(user, 1);

    const cutAfter = await correct(
      user,
      "d1-s2",
      "Good morning, everyone, and welcome back. The court has read it.",
      GREETED
    );
    expect(count("Result 2 of 3")).toBeDefined();
    await correct(user, "d1-s2", "The court has read it.", cutAfter);

    expect(count("Result 2 of 3")).toBeDefined();
    expect(currentMark()?.closest('[id="d1-s2"]')).not.toBeNull();
  });

  it.each([
    ["shorter", "The court sits."],
    ["longer", "Good morning to you all, the court will now sit."],
  ])("keeps the current result when a section before it is made %s", async (_, text) => {
    const user = userEvent.setup();
    await onTheSecondResult(user);

    await correct(user, "d1-s1", text);

    expect(count("Result 2 of 3")).toBeDefined();
    expect(currentMark()?.closest('[id="d1-s2"]')).not.toBeNull();
  });

  it("keeps the current result in a section combined with the one before it", async () => {
    const user = userEvent.setup();
    await onTheSecondResult(user);
    const [first, second, third] = THREE_COURTS;
    const combined = job("day-1", [
      {
        ...first,
        id: "d1-s12",
        text: `${first.text} ${second.text}`,
        words: [...(first.words ?? []), ...(second.words ?? [])],
        duration: 50,
      },
      third,
    ]);
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === "POST" ? respond({ job: combined }) : serveJobs(url)
    );

    await choosePassageItem(user, row("d1-s1"), "Combine with section below");

    await waitFor(() =>
      expect(document.getElementById("d1-s12")).not.toBeNull()
    );
    expect(count("Result 2 of 3")).toBeDefined();
    expect(currentMark()?.closest('[id="d1-s12"]')).not.toBeNull();
    expect(transcriptMarks().indexOf(currentMark() as HTMLElement)).toBe(1);
  });

  describe("on a later day", () => {
    // "court" is said twice on day 1, then once in each of these.
    const DAY_2 = [
      section("d2-s1", "Judge", "The court will sit.", 10),
      section("d2-s2", "Counsel", "The court has read the bundle.", 40),
      section("d2-s3", "Judge", "Is the court ready to begin?", 70),
    ];

    async function onDay2sSecondResult(
      user: ReturnType<typeof userEvent.setup>
    ) {
      jobs = { "day-2": job("day-2", DAY_2) };
      render(
        <HearingDetailView
          initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
        />
      );
      await user.type(searchField(), "court{Enter}");
      await waitFor(() => expect(count("Result 1 of 5")).toBeDefined());
      for (const place of [2, 3, 4]) {
        await user.click(stripButton("Next"));
        await waitFor(() =>
          expect(count(`Result ${place} of 5`)).toBeDefined()
        );
      }
      await waitFor(() => expect(currentDay()).toBe("day-2"));
    }

    it.each([
      ["Next", "Result 4 of 4", "d2-s3"],
      ["Previous", "Result 3 of 4", "d2-s1"],
    ])("goes with %s to the result beside one corrected away", async (button, expected, id) => {
      const user = userEvent.setup();
      await onDay2sSecondResult(user);

      await correct(
        user,
        "d2-s2",
        "The panel has read the bundle.",
        DAY_2,
        "day-2"
      );
      expect(count("4 results")).toBeDefined();
      await user.click(stripButton(button));

      await waitFor(() => expect(count(expected)).toBeDefined());
      expect(currentMark()?.closest(`[id="${id}"]`)).not.toBeNull();
    });

    it("keeps the current result when its own section is edited", async () => {
      const user = userEvent.setup();
      await onDay2sSecondResult(user);

      await correct(
        user,
        "d2-s2",
        "Now the court has read the bundle.",
        DAY_2,
        "day-2"
      );

      expect(count("Result 4 of 5")).toBeDefined();
      expect(currentMark()?.closest('[id="d2-s2"]')).not.toBeNull();
    });
  });

  describe("the line of the list with focus, as a save lands", () => {
    const lines = () =>
      within(within(strip()).getByRole("list")).getAllByRole("button");
    const afterFocusedMatch = () => {
      const focused = document.activeElement as HTMLElement;
      expect(lines()).toContain(focused);
      return focused.querySelector("mark")?.nextSibling?.textContent;
    };

    async function savedWithFocusOn(
      line: number,
      text: string,
      edited: string,
      landedCount: string
    ) {
      const user = userEvent.setup();
      const sections = [section("d1-s1", "Judge", text, 5)];
      render(
        <HearingDetailView
          initialHearing={oneDayHearing(job("day-1", sections))}
        />
      );
      await user.type(searchField(), "court{Enter}");
      await user.click(
        await within(searchForm()).findByRole("button", {
          name: "Show all results",
        })
      );
      let land: () => void = () => undefined;
      const landed = new Promise<void>((resolve) => {
        land = resolve;
      });
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
        init?.method === "PATCH"
          ? landed.then(() =>
              respond({
                job: job("day-1", [{ ...sections[0], correctedText: edited }]),
              })
            )
          : serveJobs(url)
      );
      await choosePassageItem(user, row("d1-s1"), "Edit section");
      const editor = screen.getByRole("textbox");
      await user.clear(editor);
      await user.type(editor, edited);
      await user.click(screen.getByRole("button", { name: "Save" }));
      lines()[line].focus();
      const before = afterFocusedMatch();

      await act(async () => land());
      await waitFor(() => expect(count(landedCount)).toBeDefined());
      return { user, before };
    }

    it.each([
      [
        "at the start of its section",
        "court new, court alpha, court bravo.",
        "Result 2 of 3",
      ],
      [
        "in the middle of its section",
        "court alpha, court new, court bravo.",
        "Result 1 of 3",
      ],
    ])("stays on its result when the save adds one before it %s, and Enter goes to that result", async (_, edited, landedCount) => {
      const { user, before } = await savedWithFocusOn(
        1,
        "court alpha, court bravo.",
        edited,
        landedCount
      );

      expect(before).toBe(" bravo.");
      expect(afterFocusedMatch()).toBe(" bravo.");
      await user.keyboard("{Enter}");
      await waitFor(() => expect(count("Result 3 of 3")).toBeDefined());
      expect(afterFocusedMatch()).toBe(" bravo.");
    });

    it.each([
      [
        "the line after it",
        1,
        "court alpha, count bravo, court charlie, court delta, court echo.",
        "Result 1 of 4",
        "charlie",
      ],
      [
        "the line before it, if it was the last",
        4,
        "court alpha, court bravo, court charlie, court delta, count echo.",
        "Result 1 of 4",
        "delta",
      ],
      [
        "the line after it, if it was the first",
        0,
        "count alpha, court bravo, court charlie, court delta, court echo.",
        "4 results",
        "bravo",
      ],
      [
        "the line after it, if the save takes the line before it too",
        2,
        "court alpha, count bravo, count charlie, court delta, court echo.",
        "Result 1 of 3",
        "delta",
      ],
      [
        "the line after it, if the save takes the first line too",
        2,
        "count alpha, court bravo, count charlie, court delta, court echo.",
        "3 results",
        "delta",
      ],
    ])("goes to %s once the save takes away its result", async (_, line, edited, landedCount, word) => {
      await savedWithFocusOn(
        line,
        "court alpha, court bravo, court charlie, court delta, court echo.",
        edited,
        landedCount
      );

      expect(afterFocusedMatch()?.match(/\w+/)?.[0]).toBe(word);
    });

    it("goes to the search field once the save takes away the only result", async () => {
      await savedWithFocusOn(
        0,
        "court alpha.",
        "count alpha.",
        "No results found for “court”."
      );

      expect(document.activeElement).toBe(searchField());
    });
  });
});

describe("searching a hearing of several days", () => {
  it("keeps the result with focus where it is, and offers those it moves up out of the list, as a day between two drawn days comes in", async () => {
    const user = userEvent.setup();
    jobs = { "day-2": job("day-2", courtSections(2, 30)) };
    let releaseDay2: () => void = () => undefined;
    gates["day-2"] = new Promise((resolve) => {
      releaseDay2 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", courtSections(1, 40)),
          job("day-2"),
          job("day-3", courtSections(3, 60)),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 100 so far")).toBeDefined());
    await user.click(stripButton("Show all results"));
    const lines = () =>
      within(within(strip()).getByRole("list")).getAllByRole("button");
    const last = lines()[99];
    last.focus();

    await act(async () => releaseDay2());

    await waitFor(() => expect(count("Result 1 of 130")).toBeDefined());
    expect(document.activeElement).toBe(last);
    expect(lines()[99]).toBe(last);
    expect(
      within(strip()).getByRole("button", { name: "Show 30 earlier" })
    ).toBeDefined();
  }, 15000);

  it("keeps the results it lists, and focus, as an earlier day's come in, and offers those", async () => {
    const user = userEvent.setup();
    jobs = { "day-1": job("day-1", DAY_1) };
    let releaseDay1: () => void = () => undefined;
    gates["day-1"] = new Promise((resolve) => {
      releaseDay1 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1"), job("day-2", courtDay(2))])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(within(searchForm()).getByText(/^Result 1 of 1/)).toBeDefined()
    );
    await user.click(stripButton("Show all results"));
    const lines = () =>
      within(within(strip()).getByRole("list")).getAllByRole("button");
    lines()[0].focus();

    await act(async () => releaseDay1());

    await waitFor(() => expect(count("Result 3 of 3")).toBeDefined());
    expect(lines()).toHaveLength(1);
    expect(document.activeElement).toBe(lines()[0]);
    await user.click(
      within(strip()).getByRole("button", { name: "Show 2 earlier" })
    );
    expect(lines()).toHaveLength(3);
    expect(document.activeElement).toBe(lines()[0]);
  });

  it("fetches no other day until asked to search", async () => {
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2"),
          job("day-3"),
        ])}
      />
    );
    await act(() => Promise.resolve());

    expect(jobReads()).toEqual([]);
  });

  it("searches the other days one at a time, and counts across the hearing", async () => {
    const user = userEvent.setup();
    jobs = {
      "day-2": job("day-2", courtDay(2)),
      "day-3": job("day-3", courtDay(3)),
    };
    let releaseDay2: () => void = () => undefined;
    gates["day-2"] = new Promise((resolve) => {
      releaseDay2 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2"),
          job("day-3"),
        ])}
      />
    );

    await user.type(searchField(), "court{Enter}");

    await waitFor(() => expect(count("Result 1 of 2 so far")).toBeDefined());
    expect(screen.getByText("Searching day 2 of 3…")).toBeDefined();
    expect(jobReads()).toEqual(["/api/jobs/day-2"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/jobs/day-2",
      expect.objectContaining({ cache: "no-store" })
    );

    releaseDay2();

    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-3"]);
    expect(screen.queryByText(/^Searching/)).toBeNull();
    await waitFor(() => expect(announced()).toBe("4 results for “court”."));
  });

  it("steps through every result in turn when a later day has several", async () => {
    const user = userEvent.setup();
    jobs = {
      "day-2": job("day-2", [
        section("d2-s1", "Judge", "The court will rise.", 10),
        section("d2-s2", "Counsel", "May it please the court.", 40),
      ]),
    };
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());

    for (const place of [2, 3, 4, 1]) {
      await user.click(stripButton("Next"));
      await waitFor(() => expect(count(`Result ${place} of 4`)).toBeDefined());
    }
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(count("Result 4 of 4")).toBeDefined());
    expect(announced()).toBe("Result 4 of 4, Day 2, 0:44, Counsel");
  });

  it("keeps its results when the day of the current one is deleted", async () => {
    multiDay = true;
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2", courtDay(2)),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 3")).toBeDefined());
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));

    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === "DELETE"
        ? Promise.resolve({
            ok: true,
            status: 204,
            json: () => Promise.reject(),
          })
        : serveJobs(url)
    );
    await askToDeleteDay(user, 2);
    await confirmDelete(user);

    await waitFor(() => expect(count("2 results")).toBeDefined());
    expect(currentMark()).toBeNull();
  });

  it("goes to the first result even when more arrive before it can", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    jobs = { "day-2": job("day-2", courtDay(2)) };
    let releaseDay2: () => void = () => undefined;
    gates["day-2"] = new Promise((resolve) => {
      releaseDay2 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    fireEvent.change(searchField(), { target: { value: "court" } });
    fireEvent.submit(searchForm());
    expect(count("2 results so far")).toBeDefined();

    // Day 2's results come in before the jump to the first has happened.
    await act(async () => {
      releaseDay2();
      for (let tick = 0; tick < 20; tick += 1) await Promise.resolve();
    });
    expect(count("3 results")).toBeDefined();

    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(count("Result 1 of 3")).toBeDefined();
  });

  it("does not go to the first result when the judge picks a day before it could", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2", courtDay(2)),
        ])}
      />
    );
    fireEvent.change(searchField(), { target: { value: "court" } });
    fireEvent.submit(searchForm());
    expect(count("3 results")).toBeDefined();

    fireEvent.click(
      within(dayHeading("day-2")).getByRole("button", {
        name: "Listen to this day",
      })
    );
    act(() => {
      vi.runOnlyPendingTimers();
    });

    expect(count("3 results")).toBeDefined();
    expect(currentMark()).toBeNull();
    expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-2");
  });

  it("goes to a result on another day without fetching that day again", async () => {
    const user = userEvent.setup();
    jobs = {
      "day-2": job("day-2", courtDay(2)),
      "day-3": job("day-3", courtDay(3)),
    };
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2"),
          job("day-3"),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());

    await user.click(stripButton("Previous"));

    expect(count("Result 4 of 4")).toBeDefined();
    await waitFor(() => expect(currentDay()).toBe("day-3"));
    expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-3");
    loadAudio(container);
    expect(audioOf(container).currentTime).toBe(22);
    expect(announced()).toBe("Result 4 of 4, Day 3, 0:24, Judge");
    expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-3"]);
  });

  it("says which day could not be searched, and searches it again when asked", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    jobs = { "day-2": 500 };
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "court{Enter}");

    await waitFor(() =>
      expect(screen.getByText("Day 2 could not be searched.")).toBeDefined()
    );
    expect(count("Result 1 of 2")).toBeDefined();

    jobs = { "day-2": job("day-2", courtDay(2)) };
    await user.click(
      within(strip()).getByRole("button", { name: "Try again" })
    );

    await waitFor(() => expect(count("Result 1 of 3")).toBeDefined());
    expect(screen.queryByText("Day 2 could not be searched.")).toBeNull();
    expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-2"]);
    consoleError.mockRestore();
  });

  it("lets a day it has started to download land when a day before it is searched again", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    jobs = { "day-2": 500, "day-3": job("day-3", courtDay(3)) };
    let releaseDay3: () => void = () => undefined;
    gates["day-3"] = new Promise((resolve) => {
      releaseDay3 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2"),
          job("day-3"),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-3"])
    );

    jobs["day-2"] = job("day-2", courtDay(2));
    await user.click(
      within(strip()).getByRole("button", { name: "Try again" })
    );
    await act(async () => releaseDay3());

    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    expect(jobReads()).toEqual([
      "/api/jobs/day-2",
      "/api/jobs/day-3",
      "/api/jobs/day-2",
    ]);
    consoleError.mockRestore();
  });

  it("searches a day that could not be searched again for a new search", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    jobs = { "day-2": 500 };
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(screen.getByText("Day 2 could not be searched.")).toBeDefined()
    );

    jobs = { "day-2": job("day-2", courtDay(2)) };
    await user.clear(searchField());
    await user.type(searchField(), "back{Enter}");

    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    expect(screen.queryByText("Day 2 could not be searched.")).toBeNull();
    expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-2"]);
    consoleError.mockRestore();
  });

  it("reads out what could not be searched with the count, and goes to what is found when it is searched again", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    jobs = { "day-2": 500 };
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "back{Enter}");
    await waitFor(() =>
      expect(announced()).toBe(
        "No results found for “back”. Day 2 could not be searched."
      )
    );

    jobs = { "day-2": job("day-2", courtDay(2)) };
    await user.click(
      within(strip()).getByRole("button", { name: "Try again" })
    );

    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    await waitFor(() => expect(currentDay()).toBe("day-2"));
    consoleError.mockRestore();
  });

  it("counts the day being searched among all the days, past one that could not be searched", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    jobs = { "day-2": 500, "day-3": job("day-3", courtDay(3)) };
    gates["day-3"] = new Promise<void>(() => undefined);
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2"),
          job("day-3"),
        ])}
      />
    );

    await user.type(searchField(), "court{Enter}");

    expect(await screen.findByText("Searching day 3 of 3…")).toBeDefined();
    consoleError.mockRestore();
  });

  it("counts the day being searched among all the days, past one still being transcribed", async () => {
    const user = userEvent.setup();
    jobs = { "day-3": job("day-3", courtDay(3)) };
    gates["day-3"] = new Promise<void>(() => undefined);
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2", undefined, { status: "PROCESSING" }),
          job("day-3"),
        ])}
      />
    );

    await user.type(searchField(), "court{Enter}");

    expect(await screen.findByText("Searching day 3 of 3…")).toBeDefined();
  });

  it("counts the first day of the hearing when that is the day being searched", async () => {
    const user = userEvent.setup();
    jobs = { "day-1": job("day-1", courtDay(1)) };
    gates["day-1"] = new Promise<void>(() => undefined);
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1"), job("day-2", courtDay(2))])}
      />
    );

    await user.type(searchField(), "court{Enter}");

    expect(await screen.findByText("Searching day 1 of 2…")).toBeDefined();
  });

  it("does not go to a result that turns up after a search that found none", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const user = userEvent.setup();
    jobs = { "day-2": job("day-2", courtDay(2)) };
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2", undefined, { status: "PROCESSING" }),
        ])}
      />
    );
    await user.type(searchField(), "back{Enter}");
    expect(count("No results found for “back”.")).toBeDefined();

    // Day 2 finishes being transcribed, with a result in it.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    vi.useRealTimers();
    await waitFor(() => expect(count("1 result")).toBeDefined());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(count("1 result")).toBeDefined();
    expect(currentMark()).toBeNull();
    expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-1");
  });

  it.each([
    ["Next", "the first", "Result 1 of 3"],
    ["Previous", "the last", "Result 3 of 3"],
  ])("goes with %s to %s of the results that turned up after a search that found none", async (button, _, expected) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const user = userEvent.setup();
    jobs = {
      "day-2": job("day-2", [
        section("d2-s1", "Judge", "We are back in court.", 20),
        section("d2-s2", "Counsel", "Back to the bundle, please.", 50),
        section("d2-s3", "Judge", "We come back to it at two.", 80),
      ]),
    };
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2", undefined, { status: "PROCESSING" }),
        ])}
      />
    );
    await user.type(searchField(), "back{Enter}");
    expect(count("No results found for “back”.")).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    vi.useRealTimers();
    await waitFor(() => expect(count("3 results")).toBeDefined());

    await user.click(stripButton(button));

    await waitFor(() => expect(count(expected)).toBeDefined());
    expect(currentMark()).not.toBeNull();
  });

  it("reads a day the page is loading once, and searches it once it is loaded", async () => {
    const user = userEvent.setup();
    jobs = {
      "day-1": job("day-1", DAY_1),
      "day-2": job("day-2", courtDay(2)),
    };
    let releaseDay1: () => void = () => undefined;
    gates["day-1"] = new Promise((resolve) => {
      releaseDay1 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1"), job("day-2")])}
      />
    );
    await waitFor(() => expect(jobReads()).toEqual(["/api/jobs/day-1"]));

    await user.type(searchField(), "madam{Enter}");
    await waitFor(() =>
      expect(jobReads()).toEqual(["/api/jobs/day-1", "/api/jobs/day-2"])
    );
    expect(count("No results so far")).toBeDefined();
    await act(async () => releaseDay1());

    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    expect(jobReads()).toEqual(["/api/jobs/day-1", "/api/jobs/day-2"]);
  });

  it("searches a day the page has loaded with an empty transcript without reading it again", async () => {
    const user = userEvent.setup();
    jobs = { "day-1": job("day-1"), "day-2": job("day-2", courtDay(2)) };
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1"), job("day-2")])}
      />
    );
    expect(await screen.findByText(/no content to display/i)).toBeDefined();

    await user.type(searchField(), "court{Enter}");

    await waitFor(() => expect(count("Result 1 of 1")).toBeDefined());
    expect(jobReads()).toEqual(["/api/jobs/day-1", "/api/jobs/day-2"]);
  });

  it("stays where the judge moves the player while a search is still looking for a first result", async () => {
    const user = userEvent.setup();
    jobs = { "day-2": job("day-2", courtDay(2)) };
    let releaseDay2: () => void = () => undefined;
    gates["day-2"] = new Promise((resolve) => {
      releaseDay2 = resolve;
    });
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    loadAudio(container);
    await user.type(searchField(), "back{Enter}");
    expect(count("No results so far")).toBeDefined();

    await user.click(
      screen.getByRole("button", { name: "Forward 10 seconds" })
    );
    await act(async () => releaseDay2());

    await waitFor(() => expect(count("1 result")).toBeDefined());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(count("1 result")).toBeDefined();
    expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-1");
    expect(audioOf(container).currentTime).toBe(10);
  });

  it("reads a day the search is loading once when the judge opens it", async () => {
    const user = userEvent.setup();
    jobs = { "day-2": job("day-2", courtDay(2)) };
    let releaseDay2: () => void = () => undefined;
    gates["day-2"] = new Promise((resolve) => {
      releaseDay2 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(jobReads()).toEqual(["/api/jobs/day-2"]));

    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 2" })
    );
    expect(screen.getByText("Loading the transcript...")).toBeDefined();
    await act(async () => releaseDay2());

    await waitFor(() => expect(drawnDays()).toContain("day-2"));
    expect(jobReads()).toEqual(["/api/jobs/day-2"]);
  });

  it("stops saying a day could not be searched once it is loaded to be read", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    jobs = { "day-2": 500 };
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(screen.getByText("Day 2 could not be searched.")).toBeDefined()
    );

    jobs = { "day-2": job("day-2", courtDay(2)) };
    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 2" })
    );

    await waitFor(() => expect(drawnDays()).toContain("day-2"));
    expect(screen.queryByText("Day 2 could not be searched.")).toBeNull();
    expect(count("Result 1 of 3")).toBeDefined();
    consoleError.mockRestore();
  });

  it("keeps the strip in view with its results open, while it would be in view without them", async () => {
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
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    jobs = { "day-2": job("day-2", courtDay(2)) };
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 3")).toBeDefined());
    await user.click(stripButton("Show all results"));
    const sticky = searchForm().closest<HTMLElement>(".sticky");
    const results = strip().querySelector("[data-search-results]");

    Object.defineProperty(sticky, "offsetHeight", {
      configurable: true,
      value: window.innerHeight - 100,
    });
    Object.defineProperty(results, "offsetHeight", {
      configurable: true,
      value: window.innerHeight / 2,
    });
    for (const report of reports) report();

    expect(sticky?.style.position).toBe("");
    expect(document.documentElement.style.scrollPaddingTop).toBe(
      `calc(${window.innerHeight - 100}px + var(--chrome-top))`
    );
  });

  it("says a day answered without its transcript could not be searched", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/jobs/day-2" ? respond({}) : serveJobs(url)
    );
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );

    await user.type(searchField(), "court{Enter}");

    await waitFor(() =>
      expect(screen.getByText("Day 2 could not be searched.")).toBeDefined()
    );
    expect(count("Result 1 of 2")).toBeDefined();
    consoleError.mockRestore();
  });

  it("counts a day without sections as having no results", async () => {
    const user = userEvent.setup();
    jobs = { "day-2": job("day-2", undefined) };
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );

    await user.type(searchField(), "court{Enter}");

    await waitFor(() => expect(announced()).toBe("2 results for “court”."));
    expect(screen.queryByText("Day 2 could not be searched.")).toBeNull();
  });

  it("does not count a download stopped as the page closes as a failure", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    jobs = { "day-2": job("day-2", courtDay(2)) };
    let firstRead = true;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url !== "/api/jobs/day-2" || !firstRead) return serveJobs(url);
      firstRead = false;
      return new Promise((_, reject) =>
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("The read was stopped.", "AbortError"))
        )
      );
    });
    const { unmount } = render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(jobReads()).toEqual(["/api/jobs/day-2"]));
    const { signal } = fetchMock.mock.calls.find(
      (call) => call[0] === "/api/jobs/day-2"
    )?.[1] as RequestInit;

    unmount();
    await act(() => Promise.resolve());

    expect(signal?.aborted).toBe(true);
    expect(consoleError).not.toHaveBeenCalledWith(
      "Failed to search a day's transcript",
      expect.anything()
    );
    consoleError.mockRestore();
  });

  it("says a day still being transcribed was not searched", async () => {
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2", undefined, { status: "PROCESSING" }),
        ])}
      />
    );

    await user.type(searchField(), "court{Enter}");

    await waitFor(() => expect(count("Result 1 of 2")).toBeDefined());
    expect(
      screen.getByText("Day 2 is still being transcribed and was not searched.")
    ).toBeDefined();
    expect(announced()).toBe(
      "Result 1 of 2, Day 1, 0:13, Judge. Day 2 is still being transcribed and was not searched."
    );
  });

  it("lets a day it has started to download land when the search is cleared, and searches it the next time", async () => {
    const user = userEvent.setup();
    jobs = { "day-2": job("day-2", courtDay(2)) };
    let releaseDay2: () => void = () => undefined;
    gates["day-2"] = new Promise((resolve) => {
      releaseDay2 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1", DAY_1), job("day-2")])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(jobReads()).toEqual(["/api/jobs/day-2"]));
    const { signal } = fetchMock.mock.calls.find(
      (call) => call[0] === "/api/jobs/day-2"
    )?.[1] as RequestInit;

    await user.click(stripButton("Clear"));
    expect(signal?.aborted).toBe(false);
    expect(screen.queryByText(/^Searching/)).toBeNull();
    await act(async () => releaseDay2());
    await user.type(searchField(), "court{Enter}");

    await waitFor(() => expect(count("Result 1 of 3")).toBeDefined());
    expect(jobReads()).toEqual(["/api/jobs/day-2"]);
  });

  it(`keeps ${DAYS_KEPT_WHOLE} days whole, and fetches a day beyond them again to show its result`, async () => {
    const user = userEvent.setup();
    const others = Array.from({ length: DAYS_KEPT_WHOLE + 1 }, (_, i) => i + 2);
    const last = others[others.length - 1];
    jobs = Object.fromEntries(
      others.map((n) => [`day-${n}`, job(`day-${n}`, courtDay(n))])
    );
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          ...others.map((n) => job(`day-${n}`)),
        ])}
      />
    );
    const total = 2 + others.length;
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count(`Result 1 of ${total}`)).toBeDefined());
    const searchReads = others.map((n) => `/api/jobs/day-${n}`);
    expect(jobReads()).toEqual(searchReads);

    await user.click(stripButton("Next"));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));
    expect(jobReads()).toEqual(searchReads);

    await user.click(stripButton("Show all results"));
    const lines = within(within(strip()).getByRole("list")).getAllByRole(
      "button"
    );
    await user.click(lines[lines.length - 1]);

    await waitFor(() => expect(currentDay()).toBe(`day-${last}`));
    expect(jobReads()).toEqual([...searchReads, `/api/jobs/day-${last}`]);
    expect(audioOf(container).getAttribute("src")).toBe(
      `/api/audio/day-${last}`
    );
    loadAudio(container);
    expect(audioOf(container).currentTime).toBe(22);
  });

  it(`keeps the day in the player whole when it has kept ${DAYS_KEPT_WHOLE} days whole`, async () => {
    const user = userEvent.setup();
    const others = Array.from({ length: DAYS_KEPT_WHOLE + 1 }, (_, i) => i + 2);
    const last = others[others.length - 1];
    jobs = Object.fromEntries(
      others.map((n) => [`day-${n}`, job(`day-${n}`, courtDay(n))])
    );
    let releaseLast: () => void = () => undefined;
    gates[`day-${last}`] = new Promise((resolve) => {
      releaseLast = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          ...others.map((n) => job(`day-${n}`)),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    const searchReads = others.map((n) => `/api/jobs/day-${n}`);
    await waitFor(() => expect(jobReads()).toEqual(searchReads));

    await user.click(
      screen.getByRole("button", { name: `Show the transcript of day ${last}` })
    );
    await act(async () => releaseLast());

    await waitFor(() => expect(drawnDays()).toContain(`day-${last}`));
    expect(jobReads()).toEqual(searchReads);
  });

  it(`keeps only the index of a day beyond the ${DAYS_KEPT_WHOLE} it keeps whole once the page lets it go`, async () => {
    const user = userEvent.setup();
    const others = Array.from({ length: DAYS_KEPT_WHOLE + 1 }, (_, i) => i + 2);
    const last = `day-${others[others.length - 1]}`;
    jobs = Object.fromEntries(
      others.map((n) => [`day-${n}`, job(`day-${n}`, courtDay(n))])
    );
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          ...others.map((n) => job(`day-${n}`)),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(count(`Result 1 of ${2 + others.length}`)).toBeDefined()
    );
    const searchReads = others.map((n) => `/api/jobs/day-${n}`);

    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe(last));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-1"));
    expect(drawnDays()).toEqual(["day-1"]);
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe(last));

    expect(jobReads()).toEqual([
      ...searchReads,
      `/api/jobs/${last}`,
      `/api/jobs/${last}`,
    ]);
  });

  it("goes nowhere later when the day of a result could not be loaded to show it", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const others = Array.from({ length: DAYS_KEPT_WHOLE + 1 }, (_, i) => i + 2);
    const last = `day-${others[others.length - 1]}`;
    jobs = Object.fromEntries(
      others.map((n) => [`day-${n}`, job(`day-${n}`, courtDay(n))])
    );
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          ...others.map((n) => job(`day-${n}`)),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(count(`Result 1 of ${2 + others.length}`)).toBeDefined()
    );
    const lastDay = jobs[last];
    jobs[last] = 500;

    await user.click(stripButton("Show all results"));
    const lines = within(within(strip()).getByRole("list")).getAllByRole(
      "button"
    );
    await user.click(lines[lines.length - 1]);
    await screen.findByText("This transcript could not be loaded.");

    jobs[last] = lastDay;
    const scrolled = vi.mocked(Element.prototype.scrollIntoView);
    scrolled.mockClear();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(drawnDays()).toContain(last));
    loadAudio(container);

    expect(audioOf(container).getAttribute("src")).toBe(`/api/audio/${last}`);
    expect(audioOf(container).currentTime).toBe(0);
    expect(
      scrolled.mock.contexts.filter(
        (element) => (element as Element).tagName === "MARK"
      )
    ).toEqual([]);
    consoleError.mockRestore();
  });
});

describe("the days a search loads", () => {
  const threeDays = () =>
    hearingOf([job("day-1", DAY_1), job("day-2"), job("day-3")]);

  beforeEach(() => {
    jobs = {
      "day-2": job("day-2", courtDay(2)),
      "day-3": job("day-3", courtDay(3)),
    };
  });

  it("lets go of the day it loaded for a result on going on to another day, and keeps it to show again", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={threeDays()} />);
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());

    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));

    expect(drawnDays()).toEqual(["day-1", "day-2"]);
    expect(
      screen.getByRole("button", { name: "Show the transcript of day 3" })
    ).toBeDefined();
    expect(count("Result 3 of 4")).toBeDefined();

    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));
    expect(drawnDays()).toEqual(["day-1", "day-3"]);
    expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-3"]);
  });

  it("keeps a day the judge chose in the list of days", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={threeDays()} />);
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    await user.click(stripButton("Next"));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));

    await user.selectOptions(
      screen.getByRole("combobox", { name: /^Show/ }),
      "day-2"
    );
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));

    expect(drawnDays()).toEqual(["day-1", "day-2", "day-3"]);
  });

  it("keeps a day the judge put in the player", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={threeDays()} />);
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    await user.click(stripButton("Next"));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));

    await user.click(
      within(dayHeading("day-1")).getByRole("button", {
        name: "Listen to this day",
      })
    );
    await user.click(
      within(dayHeading("day-2")).getByRole("button", {
        name: "Listen to this day",
      })
    );
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));

    expect(drawnDays()).toEqual(["day-1", "day-2", "day-3"]);
  });

  it("shows a day it let go when the judge asks, without fetching it, and keeps it", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={threeDays()} />);
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    await user.click(stripButton("Next"));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-1"));
    expect(drawnDays()).toEqual(["day-1"]);

    await user.click(
      within(dayHeading("day-2")).getByRole("button", {
        name: "Listen to this day",
      })
    );
    await waitFor(() => expect(drawnDays()).toEqual(["day-1", "day-2"]));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(count("Result 3 of 4")).toBeDefined());
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-1"));

    expect(drawnDays()).toEqual(["day-1", "day-2"]);
    expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-3"]);
  });

  it("keeps a day with an editor open in it until the editor is closed", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={threeDays()} />);
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));

    await choosePassageItem(user, drawnDay("day-3"), "Edit section");
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));
    expect(drawnDays()).toEqual(["day-1", "day-2", "day-3"]);

    await user.click(
      within(drawnDay("day-3")).getByRole("button", { name: "Cancel" })
    );
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-1"));
    expect(drawnDays()).toEqual(["day-1"]);
  });

  it("keeps a day the judge has moved into when a later first result lets days go", async () => {
    const user = userEvent.setup();
    jobs["day-4"] = job("day-4", [
      section("d4-s1", "Judge", "The interpreter has arrived.", 30),
    ]);
    let releaseDay4: () => void = () => undefined;
    gates["day-4"] = new Promise((resolve) => {
      releaseDay4 = resolve;
    });
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          job("day-2"),
          job("day-3"),
          job("day-4"),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4 so far")).toBeDefined());
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));

    await user.clear(searchField());
    await user.type(searchField(), "interpreter{Enter}");
    const inDay3 = within(drawnDay("day-3")).getAllByRole("button")[0];
    inDay3.focus();
    await act(async () => releaseDay4());

    await waitFor(() => expect(currentDay()).toBe("day-4"));
    expect(drawnDays()).toContain("day-3");
    expect(document.activeElement).toBe(inDay3);
  });

  it("keeps the days it loaded while a change is being saved", async () => {
    const user = userEvent.setup();
    jobs["day-2"] = job("day-2", [
      ...courtDay(2),
      section("d2-s2", "Counsel", "Thank you.", 50),
    ]);
    let releaseCombine: () => void = () => undefined;
    const combined = new Promise<void>((resolve) => {
      releaseCombine = resolve;
    });
    fetchMock.mockImplementation(async (url: string) => {
      if (url !== "/api/jobs/day-2/segments/d2-s1/merge-next") {
        return serveJobs(url);
      }
      await combined;
      return respond({
        job: job("day-2", [
          section("d2-s1", "Judge", "We are back in court. Thank you.", 20),
        ]),
      });
    });
    render(<HearingDetailView initialHearing={threeDays()} />);
    await user.type(searchField(), "court{Enter}");
    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    await user.click(stripButton("Next"));
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-2"));

    await choosePassageItem(
      user,
      document.getElementById("d2-s1") as HTMLElement,
      "Combine with section below"
    );
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-3"));
    expect(drawnDays()).toEqual(["day-1", "day-2", "day-3"]);

    await act(async () => releaseCombine());
    await waitFor(() =>
      expect(within(drawnDay("day-2")).queryByText("Thank you.")).toBeNull()
    );
    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-1"));
    expect(drawnDays()).toEqual(["day-1"]);
  });

  // Goes to the last result, on a day beyond those kept whole, and holds that
  // day's download until `release` is called.
  async function goToAResultWhoseDayIsLoading() {
    const user = userEvent.setup();
    const others = Array.from({ length: DAYS_KEPT_WHOLE + 1 }, (_, i) => i + 2);
    const last = `day-${others[others.length - 1]}`;
    jobs = Object.fromEntries(
      others.map((n) => [`day-${n}`, job(`day-${n}`, courtDay(n))])
    );
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          ...others.map((n) => job(`day-${n}`)),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(count(`Result 1 of ${2 + others.length}`)).toBeDefined()
    );
    let release: () => void = () => undefined;
    gates[last] = new Promise((resolve) => {
      release = resolve;
    });
    await user.click(stripButton("Previous"));
    await waitFor(() => expect(jobReads()).toHaveLength(others.length + 1));
    return { user, container, last, release: () => release() };
  }

  const scrolledToMarks = () =>
    vi
      .mocked(Element.prototype.scrollIntoView)
      .mock.contexts.filter(
        (element) => (element as Element).tagName === "MARK"
      );

  it.each([
    [
      "puts another day in the player",
      () =>
        within(dayHeading("day-1")).getByRole("button", {
          name: "Listen to this day",
        }),
    ],
    [
      "goes to a section of another day",
      () =>
        within(drawnDay("day-1")).getByRole("button", {
          name: "Play from 0:40, Day 1",
        }),
    ],
  ])("stays where the judge %s while the day of a result is loading", async (_, control) => {
    const { user, container, last, release } =
      await goToAResultWhoseDayIsLoading();

    await user.click(control());
    vi.mocked(Element.prototype.scrollIntoView).mockClear();
    await act(async () => release());

    await waitFor(() => expect(drawnDays()).toContain(last));
    expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-1");
    expect(scrolledToMarks()).toEqual([]);
  });

  it("stays on a result chosen while the day of the one before was loading", async () => {
    const user = userEvent.setup();
    const others = Array.from({ length: DAYS_KEPT_WHOLE + 1 }, (_, i) => i + 2);
    const last = `day-${others[others.length - 1]}`;
    jobs = Object.fromEntries(
      others.map((n) => [`day-${n}`, job(`day-${n}`, courtDay(n))])
    );
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          ...others.map((n) => job(`day-${n}`)),
        ])}
      />
    );
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(count(`Result 1 of ${2 + others.length}`)).toBeDefined()
    );
    let releaseLast: () => void = () => undefined;
    gates[last] = new Promise((resolve) => {
      releaseLast = resolve;
    });

    await user.click(stripButton("Previous"));
    await waitFor(() => expect(jobReads()).toHaveLength(others.length + 1));
    await user.click(stripButton("Next"));
    await act(async () => releaseLast());

    await waitFor(() => expect(drawnDays()).toContain(last));
    expect(currentDay()).toBe("day-1");
    expect(audioOf(container).getAttribute("src")).toBe("/api/audio/day-1");

    await user.click(stripButton("Next"));
    expect(drawnDays()).toEqual(["day-1"]);
  });
});

describe("the player once a result on another day is gone to", () => {
  let stopPlaying: () => void;
  beforeEach(() => {
    stopPlaying = playAudio();
  });
  afterEach(() => stopPlaying());

  // Day 1 says "court" at 0:13 and 1:12, and each day after it at 0:24; a
  // result is gone to 2 seconds before.
  async function searchedFromDay1(others: number, playing: boolean) {
    const user = userEvent.setup();
    const after = Array.from({ length: others }, (_, i) => `day-${i + 2}`);
    jobs = Object.fromEntries(
      after.map((id, i) => [id, job(id, courtDay(i + 2))])
    );
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", DAY_1),
          ...after.map((id) => job(id)),
        ])}
      />
    );
    loadAudio(container);
    await user.type(searchField(), "court{Enter}");
    await waitFor(() =>
      expect(count(`Result 1 of ${2 + others}`)).toBeDefined()
    );
    if (playing) await user.click(screen.getByRole("button", { name: "Play" }));
    return {
      user,
      audio: () => audioOf(container),
      load: () => loadAudio(container),
      last: after[after.length - 1],
    };
  }

  // The search keeps only the index of the last day, so going to its result
  // downloads it again.
  async function goneToTheLastDay(playing: boolean) {
    const searched = await searchedFromDay1(DAYS_KEPT_WHOLE + 1, playing);
    let release: () => void = () => undefined;
    gates[searched.last] = new Promise((resolve) => {
      release = resolve;
    });
    await searched.user.click(stripButton("Previous"));
    return { ...searched, release: () => act(async () => release()) };
  }

  it.each([
    [
      "plays on from the result once its audio has loaded, as the player was playing",
      true,
    ],
    [
      "stays paused at the result once its audio has loaded, as the player was paused",
      false,
    ],
  ])("%s", async (_, playing) => {
    const { user, audio, load } = await searchedFromDay1(1, playing);

    await user.click(stripButton("Previous"));
    expect(audio().paused).toBe(true);
    load();

    expect(audio().currentTime).toBe(22);
    expect(audio().paused).toBe(!playing);
  });

  it.each([
    [
      "plays on from a result on a day downloaded again, once it is in and its audio has loaded, as the player was playing",
      true,
    ],
    [
      "stays paused at a result on a day downloaded again, as the player was paused",
      false,
    ],
  ])("%s", async (_, playing) => {
    const { audio, load, last, release } = await goneToTheLastDay(playing);

    await release();
    await waitFor(() => expect(currentDay()).toBe(last));
    load();

    expect(audio().currentTime).toBe(22);
    expect(audio().paused).toBe(!playing);
  });

  it("plays on from a result stepped to before the last one's audio has loaded", async () => {
    const { user, audio, load } = await searchedFromDay1(1, true);

    await user.click(stripButton("Previous"));
    await user.click(stripButton("Previous"));
    load();

    expect(audio().currentTime).toBe(70);
    expect(audio().paused).toBe(false);
  });

  it("plays on from a result stepped to while the last one's day downloads", async () => {
    const { user, audio, load } = await goneToTheLastDay(true);

    await user.click(stripButton("Next"));
    await waitFor(() => expect(currentDay()).toBe("day-1"));
    load();

    expect(audio().currentTime).toBe(11);
    expect(audio().paused).toBe(false);
  });

  it("stays paused when the judge plays and pauses the player while the result's audio loads", async () => {
    const { user, audio, load } = await searchedFromDay1(1, true);

    await user.click(stripButton("Previous"));
    await user.click(screen.getByRole("button", { name: "Play" }));
    await user.click(screen.getByRole("button", { name: "Pause" }));
    load();

    expect(audio().currentTime).toBe(22);
    expect(audio().paused).toBe(true);
  });

  it("plays on from where the judge skips to while the result's audio loads", async () => {
    const { user, audio, load } = await searchedFromDay1(1, true);

    await user.click(stripButton("Previous"));
    await user.click(
      screen.getByRole("button", { name: "Forward 10 seconds" })
    );
    load();

    expect(audio().currentTime).toBe(32);
    expect(audio().paused).toBe(false);
  });

  it("warns, and shows the player paused, when the browser will not play on", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { user, audio, load } = await searchedFromDay1(1, true);
    const refused = new DOMException("Not allowed", "NotAllowedError");
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(refused);

    await user.click(stripButton("Previous"));
    await act(async () => load());

    expect(audio().paused).toBe(true);
    expect(screen.getByRole("button", { name: "Play" })).toBeDefined();
    expect(warn).toHaveBeenCalledWith(
      "Audio playback failed to start",
      refused
    );
    warn.mockRestore();
  });

  it("does not play on from the next result once the result's audio has failed to load", async () => {
    const { user, audio, load } = await searchedFromDay1(1, true);

    await user.click(stripButton("Previous"));
    fireEvent(audio(), new Event("error"));
    await user.click(stripButton("Next"));
    load();

    expect(audio().currentTime).toBe(11);
    expect(audio().paused).toBe(true);
  });

  it("does not play on to a result on a day whose audio has failed, as that day shows no player to pause", async () => {
    const { user, audio, load } = await searchedFromDay1(1, true);
    await user.click(stripButton("Previous"));
    fireEvent(audio(), new Event("error"));
    await user.click(stripButton("Next"));
    load();
    await user.click(screen.getByRole("button", { name: "Play" }));
    expect(audio().paused).toBe(false);

    await user.click(stripButton("Previous"));
    load();

    expect(audio().paused).toBe(true);
  });

  it("stays paused at a result on another day once the player has stopped by itself", async () => {
    const { user, audio, load } = await searchedFromDay1(1, true);
    await user.click(stripButton("Next"));
    act(() => audio().pause());

    await user.click(stripButton("Next"));
    load();

    expect(audio().currentTime).toBe(22);
    expect(audio().paused).toBe(true);
  });

  it("stays paused at the next result once the player, played on from a result, has stopped by itself", async () => {
    const { user, audio, load } = await searchedFromDay1(1, true);
    await user.click(stripButton("Previous"));
    load();
    expect(audio().paused).toBe(false);
    act(() => audio().pause());

    await user.click(stripButton("Next"));
    load();

    expect(audio().currentTime).toBe(11);
    expect(audio().paused).toBe(true);
  });
});

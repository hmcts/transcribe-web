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
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import { DAYS_KEPT_WHOLE } from "@/hooks/use-transcript-search";
import type {
  TranscriptionJob,
  TranscriptSegment,
  Word,
} from "@/lib/recording/types";
import { hearingOf, oneDayHearing } from "../hearing-fixtures";

// DIAAT-462: searching every day of a hearing's transcript, and going to each
// result in the text and in the audio.

vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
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
// A day's response waits for its gate, when it has one.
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
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const jobReads = () =>
  fetchMock.mock.calls
    .map((call) => call[0] as string)
    .filter((url) => url.startsWith("/api/jobs/"));

const searchForm = () => screen.getByRole("search", { name: "Transcript" });
const strip = () => searchForm().parentElement as HTMLElement;
const searchField = () =>
  screen.getByRole<HTMLInputElement>("searchbox", {
    name: "Search the transcript",
  });
const stripButton = (name: string) =>
  within(searchForm()).getByRole("button", { name });
const count = (text: string) => within(searchForm()).getByText(text);
const announced = () => within(strip()).getByRole("status").textContent;
const transcriptMarks = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-day-id] mark"));
const currentMark = () =>
  document.querySelector<HTMLElement>("mark[data-search-current]");
const currentDay = () =>
  currentMark()?.closest("[data-day-id]")?.getAttribute("data-day-id");
// The days whose sections are in the page, shown or not.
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
    expect(transcriptMarks()).toHaveLength(0);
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
});

describe("searching a hearing of several days", () => {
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

    releaseDay2();

    await waitFor(() => expect(count("Result 1 of 4")).toBeDefined());
    expect(jobReads()).toEqual(["/api/jobs/day-2", "/api/jobs/day-3"]);
    expect(screen.queryByText(/^Searching/)).toBeNull();
    await waitFor(() => expect(announced()).toBe("4 results for “court”."));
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
  });

  it("stops fetching days when the search is cleared", async () => {
    const user = userEvent.setup();
    jobs = { "day-2": job("day-2", courtDay(2)) };
    gates["day-2"] = new Promise<void>(() => undefined);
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
    expect(signal?.aborted).toBe(false);

    await user.click(stripButton("Clear"));

    expect(signal?.aborted).toBe(true);
    expect(screen.queryByText(/^Searching/)).toBeNull();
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

    await user.click(
      within(drawnDay("day-3")).getByRole("button", { name: "Edit section" })
    );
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

    await user.click(
      within(drawnDay("day-2")).getByRole("button", {
        name: "Combine with section below",
      })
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

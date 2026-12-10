import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  type TranscriptSearch,
  useTranscriptSearch,
} from "@/hooks/use-transcript-search";
import type { HearingDay, TranscriptSegment } from "@/lib/recording/types";
import { hearingOf } from "../hearing-fixtures";

// Rendered without act(), as in a browser, so that React runs a commit's
// effects in a later task than the commit, and a click can come between.

function section(id: string, text: string): TranscriptSegment {
  return {
    id,
    speaker: "Speaker 1",
    speakerColor: "#000",
    text,
    startTime: 0,
    duration: 30,
  };
}

function dayOf(segments: TranscriptSegment[]): HearingDay {
  return hearingOf([
    {
      id: "day-1",
      caseReference: "PA/00001/2026",
      tribunal: "First-tier Tribunal",
      audioFileName: "day-1.mp3",
      uploadedAt: "2026-11-10T09:00:00Z",
      status: "COMPLETED",
      segments,
    },
  ]).days[0];
}

const THREE_COURTS = [
  section("s1", "Good morning, the court will now sit."),
  section("s2", "The court has read the bundle."),
  section("s3", "Is the court ready to begin?"),
];

const NO_DAYS = new Set<string>();
const page: {
  search?: TranscriptSearch;
  setDays?: (days: HearingDay[]) => void;
  drawn?: HearingDay[];
  takenIn?: HearingDay[];
  effectsRun: number;
  clickedBeforeEffects?: boolean;
} = { effectsRun: 0 };

function Page() {
  const [days, setDays] = useState(() => [dayOf(THREE_COURTS)]);
  const search = useTranscriptSearch(days, NO_DAYS, NO_DAYS, "day-1");
  page.search = search;
  page.setDays = setDays;
  page.drawn = days;
  useEffect(() => {
    page.takenIn = days;
  }, [days]);
  useEffect(() => {
    page.effectsRun += 1;
  });
  return (
    <>
      <button
        type="button"
        onClick={() => {
          page.clickedBeforeEffects = page.takenIn !== page.drawn;
          search.choose(search.stepTo(1));
        }}
      >
        Next
      </button>
      <p>{days[0].segments?.map((s) => s.text).join(" ")}</p>
    </>
  );
}

// Until a while passes with no effects run, as they are after each commit.
async function settled() {
  let effectsRun: number;
  do {
    effectsRun = page.effectsRun;
    await new Promise((resolve) => setTimeout(resolve, 20));
  } while (effectsRun !== page.effectsRun);
}

let root: Root | undefined;
let container: HTMLElement | undefined;

afterEach(() => {
  root?.unmount();
  container?.remove();
  root = undefined;
  container = undefined;
});

it("keeps a result gone to while an edit before it is still being taken in", async () => {
  const shown = document.body.appendChild(document.createElement("div"));
  container = shown;
  root = createRoot(shown);
  root.render(<Page />);
  await settled();
  page.search?.search("court");
  await settled();
  page.search?.choose(1);
  await settled();
  const observer = new MutationObserver(() => {
    observer.disconnect();
    shown.querySelector("button")?.click();
  });
  observer.observe(shown, {
    subtree: true,
    childList: true,
    characterData: true,
  });

  setTimeout(() =>
    page.setDays?.([
      dayOf([
        section("s1", "Morning, the court will now sit."),
        THREE_COURTS[1],
        THREE_COURTS[2],
      ]),
    ])
  );
  await settled();

  expect(page.clickedBeforeEffects).toBe(true);
  expect(page.search?.current).toBe(2);
});

it("finds a result by its key, and none for a key no result has", async () => {
  const shown = document.body.appendChild(document.createElement("div"));
  container = shown;
  root = createRoot(shown);
  root.render(<Page />);
  await settled();
  page.search?.search("court");
  await settled();
  const search = page.search;
  if (!search) throw new Error("the page has not rendered");

  expect(search.placeOf(search.keyOf(1))).toBe(1);
  expect(search.placeOf("day-1:3")).toBeNull();
  expect(search.placeOf("day-2:0")).toBeNull();
});

it("finds a result by the same key once text before it in its section is edited", async () => {
  const shown = document.body.appendChild(document.createElement("div"));
  container = shown;
  root = createRoot(shown);
  root.render(<Page />);
  await settled();
  page.search?.search("court");
  await settled();
  const key = page.search?.keyOf(1) ?? "";

  page.setDays?.([
    dayOf([
      THREE_COURTS[0],
      section("s2", "Yes. The court has read the bundle."),
      THREE_COURTS[2],
    ]),
  ]);
  await settled();

  expect(page.search?.placeOf(key)).toBe(1);
  expect(page.search?.keyOf(1)).toBe(key);
});

describe("a result's key through a save to its day", () => {
  async function searched(segments: TranscriptSegment[]) {
    const shown = document.body.appendChild(document.createElement("div"));
    container = shown;
    root = createRoot(shown);
    root.render(<Page />);
    await settled();
    page.setDays?.([dayOf(segments)]);
    await settled();
    page.search?.search("court");
    await settled();
    return Array.from({ length: page.search?.total ?? 0 }, (_, place) =>
      page.search ? page.search.keyOf(place) : ""
    );
  }

  async function saved(segments: TranscriptSegment[]) {
    page.setDays?.([dayOf(segments)]);
    await settled();
    const search = page.search;
    if (!search) throw new Error("the page has not rendered");
    return search;
  }

  it("is kept by each result as one is added before them in their section, and after", async () => {
    const [alpha, bravo] = await searched([
      section("s1", "court alpha, court bravo."),
    ]);

    const search = await saved([
      section("s1", "court new, court alpha, court bravo."),
    ]);
    page.setDays?.([...(page.drawn ?? [])]);
    await settled();

    expect(search.placeOf(alpha)).toBe(1);
    expect(search.placeOf(bravo)).toBe(2);
    expect([alpha, bravo]).not.toContain(search.keyOf(0));
    expect(page.search?.placeOf(alpha)).toBe(1);
    expect(page.search?.placeOf(bravo)).toBe(2);
  });

  it("is kept by each result as one is added between them", async () => {
    const [alpha, bravo] = await searched([
      section("s1", "court alpha, court bravo."),
    ]);

    const search = await saved([
      section("s1", "court alpha, court new, court bravo."),
    ]);

    expect(search.placeOf(alpha)).toBe(0);
    expect(search.placeOf(bravo)).toBe(2);
    expect([alpha, bravo]).not.toContain(search.keyOf(1));
  });

  it("is kept by each result through two saves in a row, each measured from the one before", async () => {
    const [alpha, bravo] = await searched([
      section("s1", "court alpha, court bravo."),
    ]);
    const first = await saved([
      section("s1", "court new, court alpha, court bravo."),
    ]);
    const added = first.keyOf(0);

    const search = await saved([
      section("s1", "court new, court alpha, court bravo, court delta."),
    ]);

    expect(search.placeOf(added)).toBe(0);
    expect(search.placeOf(alpha)).toBe(1);
    expect(search.placeOf(bravo)).toBe(2);
    expect([added, alpha, bravo]).not.toContain(search.keyOf(3));
  });

  it("is kept in a section cut short before its result, and found in no other section", async () => {
    const [cut, next] = await searched([
      section("s1", "So we court."),
      section("s2", "Court rose."),
    ]);

    const search = await saved([
      section("s1", "Court."),
      section("s2", "Court rose."),
    ]);

    expect(search.placeOf(cut)).toBe(0);
    expect(search.placeOf(next)).toBe(1);
  });

  it("is kept by a result as a sentence that starts with its word is put before it", async () => {
    const [ready] = await searched([section("s1", "Court is ready.")]);

    const search = await saved([section("s1", "Court rose. Court is ready.")]);

    expect(search.placeOf(ready)).toBe(1);
    expect(search.keyOf(0)).not.toBe(ready);
  });

  it("goes with a result the save takes away, and a result it adds where that was does not get it", async () => {
    const [alpha, bravo] = await searched([
      section("s1", "Court alpha, court bravo."),
    ]);

    const search = await saved([
      section("s1", "Then court charlie, court bravo."),
    ]);

    expect(search.placeOf(alpha)).toBeNull();
    expect(search.placeOf(bravo)).toBe(1);
    expect(search.keyOf(0)).not.toBe(alpha);
  });

  it("goes with a result the save takes away, and no other result gets it", async () => {
    const [alpha, bravo] = await searched([
      section("s1", "Court alpha, court bravo."),
    ]);

    const search = await saved([section("s1", "Alpha, court bravo.")]);

    expect(search.placeOf(alpha)).toBeNull();
    expect(search.placeOf(bravo)).toBe(0);
    expect(search.keyOf(0)).toBe(bravo);
  });
});

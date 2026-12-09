import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import {
  resultKey,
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

  expect(search.placeOf(resultKey(search.hit(1)))).toBe(1);
  expect(search.placeOf("day-1:s2:5")).toBeNull();
  expect(search.placeOf("day-2:s2:4")).toBeNull();
});

it("finds a result by the same key once text before it in its section is edited", async () => {
  const shown = document.body.appendChild(document.createElement("div"));
  container = shown;
  root = createRoot(shown);
  root.render(<Page />);
  await settled();
  page.search?.search("court");
  await settled();
  const key = page.search ? resultKey(page.search.hit(1)) : "";

  page.setDays?.([
    dayOf([
      THREE_COURTS[0],
      section("s2", "Yes. The court has read the bundle."),
      THREE_COURTS[2],
    ]),
  ]);
  await settled();

  expect(page.search?.placeOf(key)).toBe(1);
  expect(page.search ? resultKey(page.search.hit(1)) : "").toBe(key);
});

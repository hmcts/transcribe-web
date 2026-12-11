import type { Page } from "@playwright/test";
import { expect, test } from "../../e2e/support/preview-user";
import {
  FIRST_SEGMENT_START,
  HEARING_DAYS_OFF,
  hearingDaysOn,
  openRecording,
  SECOND_SEGMENT,
} from "../../e2e/support/recordings";

// DIAAT-462, on a recording the setup uploaded, which a preview's Speech stub
// transcribes to FIRST_SECTION at 0:00 and SECOND_SEGMENT at 0:06, half a second a
// word: so "Speech" is said at 4.5 s and 9.5 s, "this" at 1 s and 10.5 s, and
// "the" at 4 s.
const FIRST_SECTION = `${FIRST_SEGMENT_START} test transcript from the Speech stub.`;
const LEAD_IN_SECONDS = 2;

function searchStrip(page: Page) {
  return page.getByRole("search", { name: "Transcript" });
}

function searchField(page: Page) {
  return searchStrip(page).getByRole("searchbox", {
    name: "Search the transcript",
  });
}

async function search(page: Page, query: string): Promise<void> {
  await searchField(page).fill(query);
  await searchStrip(page)
    .getByRole("button", { name: "Search", exact: true })
    .click();
}

async function expectCount(page: Page, text: string): Promise<void> {
  await expect(
    searchStrip(page).getByText(text, { exact: true })
  ).toBeVisible();
}

function transcriptMatches(page: Page) {
  return page.locator("[data-day-id] mark");
}

function playerTime(page: Page): Promise<number> {
  return page.evaluate(
    () => document.querySelector("audio")?.currentTime ?? Number.NaN
  );
}

function playerPaused(page: Page): Promise<boolean> {
  return page.evaluate(() => document.querySelector("audio")?.paused ?? true);
}

function playerSource(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector("audio")?.currentSrc ?? "");
}

async function expectCuedAt(page: Page, seconds: number): Promise<void> {
  await expect.poll(() => playerTime(page)).toBeCloseTo(seconds, 1);
  expect(await playerPaused(page)).toBe(true);
}

// Read as soon as it plays: from the start of the recording, it would take that
// long to get there.
async function expectPlayingFrom(page: Page, seconds: number): Promise<void> {
  await expect.poll(() => playerPaused(page)).toBe(false);
  expect(await playerTime(page)).toBeGreaterThanOrEqual(seconds - 0.05);
  await expect.poll(() => playerTime(page)).toBeGreaterThan(seconds + 0.5);
}

async function expectCurrentMatch(page: Page, index: number): Promise<void> {
  await expect(transcriptMatches(page).nth(index)).toHaveAttribute(
    "data-search-current",
    ""
  );
  await expect(
    page.locator("[data-day-id] mark[data-search-current]")
  ).toHaveCount(1);
}

async function speakers(page: Page): Promise<string[]> {
  return page
    .getByRole("button", { name: /^Rename speaker / })
    .evaluateAll((buttons) =>
      buttons.map(
        (b) =>
          b.getAttribute("aria-label")?.replace("Rename speaker ", "") ?? ""
      )
    );
}

// A result is cued in the player, which needs the audio's length first. It waits
// 15 seconds for it, as audio-skip-controls does, for a preview that may be cold.
async function audioLoaded(page: Page): Promise<void> {
  await expect
    .poll(
      () => page.evaluate(() => document.querySelector("audio")?.duration ?? 0),
      { timeout: 15_000 }
    )
    .toBeGreaterThan(0);
}

function searchResults(page: Page) {
  return page
    .getByRole("list", { name: "Search results" })
    .getByRole("listitem");
}

function hearingDay(page: Page, day: number) {
  return page.getByRole("region", { name: new RegExp(`^Day ${day},`) });
}

async function expectInPlayerAtResult(page: Page, day: number): Promise<void> {
  await expect(
    hearingDay(page, day).getByRole("button", { name: "In the player" })
  ).toBeVisible();
  await expect(
    hearingDay(page, day).locator("mark[data-search-current]")
  ).toBeInViewport();
}

test.describe("Transcript search", () => {
  test.beforeEach(async ({ page }) => {
    await openRecording(page, "transcript-search");
    await audioLoaded(page);
  });

  test("finds a word in any case, marks every match, and steps both ways through the results in the transcript and the audio", async ({
    page,
  }) => {
    // At full height both matches are on the first screen. In a short window the
    // transcript starts below it, so going to the first match has to bring it
    // into view.
    await page.setViewportSize({ width: 1280, height: 360 });
    await expect(page.getByText(FIRST_SECTION)).not.toBeInViewport();

    await search(page, "SPEECH");
    await expectCount(page, "Result 1 of 2");
    await expect(transcriptMatches(page)).toHaveText(["Speech", "Speech"]);
    await expectCurrentMatch(page, 0);
    await expect(transcriptMatches(page).first()).toBeInViewport();
    await expectCuedAt(page, 4.5 - LEAD_IN_SECONDS);

    // Three results ("this", "the", "this"), so a step one way lands apart from a
    // step the other way, and Enter and Shift+Enter each go from the first
    // result, where searching again would stay. "this" is 1 s in, so its lead-in
    // stops at the start of the recording.
    await search(page, "th");
    await expectCount(page, "Result 1 of 3");
    await expect(transcriptMatches(page)).toHaveCount(3);
    await expectCurrentMatch(page, 0);
    await expectCuedAt(page, 0);

    await searchField(page).press("Enter");
    await expectCount(page, "Result 2 of 3");
    await expectCurrentMatch(page, 1);
    await expectCuedAt(page, 4 - LEAD_IN_SECONDS);

    await searchStrip(page).getByRole("button", { name: "Next" }).click();
    await expectCount(page, "Result 3 of 3");
    await expectCurrentMatch(page, 2);
    await expectCuedAt(page, 10.5 - LEAD_IN_SECONDS);

    await searchStrip(page).getByRole("button", { name: "Next" }).click();
    await expectCount(page, "Result 1 of 3");
    await expectCurrentMatch(page, 0);
    await expectCuedAt(page, 0);

    await searchField(page).press("Shift+Enter");
    await expectCount(page, "Result 3 of 3");
    await expectCurrentMatch(page, 2);
    await expectCuedAt(page, 10.5 - LEAD_IN_SECONDS);

    await searchStrip(page).getByRole("button", { name: "Previous" }).click();
    await expectCount(page, "Result 2 of 3");
    await expectCurrentMatch(page, 1);
    await expectCuedAt(page, 4 - LEAD_IN_SECONDS);
  });

  test("lists each result with its time, speaker and the words around it, and goes to the one chosen", async ({
    page,
  }) => {
    const [firstSpeaker, secondSpeaker] = await speakers(page);
    await search(page, "this");
    await expectCount(page, "Result 1 of 2");

    await searchStrip(page)
      .getByRole("button", { name: "Show all results" })
      .click();
    const results = searchResults(page);
    await expect(results).toHaveCount(2);
    await expect(
      results.first().getByText(`0:01 · ${firstSpeaker}`, { exact: true })
    ).toBeVisible();
    await expect(
      results.first().getByText(FIRST_SECTION, { exact: true })
    ).toBeVisible();
    await expect(
      results.last().getByText(`0:10 · ${secondSpeaker}`, { exact: true })
    ).toBeVisible();
    await expect(
      results.last().getByText(SECOND_SEGMENT, { exact: true })
    ).toBeVisible();
    await expect(results.locator("mark")).toHaveText(["this", "this"]);

    await results.last().getByRole("button").click();
    await expectCount(page, "Result 2 of 2");
    await expect(results.last().getByRole("button")).toHaveAttribute(
      "aria-current",
      "true"
    );
    await expect(transcriptMatches(page).last()).toHaveAttribute(
      "data-search-current",
      ""
    );
    await expectCuedAt(page, 10.5 - LEAD_IN_SECONDS);
  });

  test("plays from a result, and keeps it while the judge pauses, skips and goes on", async ({
    page,
  }) => {
    await search(page, "speech");
    await expectCount(page, "Result 1 of 2");
    await expectCuedAt(page, 4.5 - LEAD_IN_SECONDS);

    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expectPlayingFrom(page, 4.5 - LEAD_IN_SECONDS);
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await expect.poll(() => playerPaused(page)).toBe(true);

    await page
      .getByRole("button", { name: /skip forward 10 seconds/i })
      .click();
    await expect.poll(() => playerTime(page)).toBeGreaterThan(12);
    await expectCount(page, "Result 1 of 2");
    await expect(transcriptMatches(page).first()).toHaveAttribute(
      "data-search-current",
      ""
    );

    await searchStrip(page).getByRole("button", { name: "Next" }).click();
    await expectCount(page, "Result 2 of 2");
    await expectCuedAt(page, 9.5 - LEAD_IN_SECONDS);

    // Back to the first result while playing: only its cue can put the player
    // behind where it was, and it plays on from there.
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expectPlayingFrom(page, 9.5 - LEAD_IN_SECONDS);
    await searchStrip(page).getByRole("button", { name: "Previous" }).click();
    await expectCount(page, "Result 1 of 2");
    await expect
      .poll(() => playerTime(page))
      .toBeLessThan(9.5 - LEAD_IN_SECONDS);
    expect(await playerTime(page)).toBeGreaterThanOrEqual(
      4.5 - LEAD_IN_SECONDS
    );
    expect(await playerPaused(page)).toBe(false);
  });

  test("says when nothing is found, and the judge can change or clear the search on the page", async ({
    page,
  }) => {
    const hearingPage = page.url();
    await search(page, "zebra");
    await expectCount(page, "No results found for “zebra”.");
    await expect(
      searchStrip(page).getByRole("button", { name: "Next" })
    ).toBeDisabled();
    await expect(transcriptMatches(page)).toHaveCount(0);

    await search(page, "audio");
    await expectCount(page, "Result 1 of 1");
    await expect(transcriptMatches(page)).toHaveText(["audio"]);

    await searchStrip(page).getByRole("button", { name: "Clear" }).click();
    await expect(searchField(page)).toHaveValue("");
    await expect(searchField(page)).toBeFocused();
    await expect(
      searchStrip(page).getByText(/^(Result|No results)/)
    ).toHaveCount(0);
    await expect(transcriptMatches(page)).toHaveCount(0);
    await expect(page.getByText(SECOND_SEGMENT)).toBeVisible();
    expect(page.url()).toBe(hearingPage);
  });
});

// The setup adds a second day to this hearing (HEARING_DAYS), with the same transcript
// and audio: only the player's source tells the days' recordings apart.
test.describe("Transcript search across a hearing's days", () => {
  test("searches every day, says which day each result is on, and opens that day's recording at it", async ({
    page,
  }) => {
    test.skip(!(await hearingDaysOn(page.request)), HEARING_DAYS_OFF);
    await openRecording(page, "transcript-search-days");
    await expect(
      hearingDay(page, 2),
      "the hearing's second day, which the setup adds only when it can read the multi_day_hearings flag"
    ).toBeAttached();
    await audioLoaded(page);
    const [firstSpeaker, secondSpeaker] = await speakers(page);
    await search(page, "speech");
    await expectCount(page, "Result 1 of 4");

    await searchStrip(page)
      .getByRole("button", { name: "Show all results" })
      .click();
    const results = searchResults(page);
    await expect(results).toHaveCount(4);
    const labels = [
      `Day 1 · 0:04 · ${firstSpeaker}`,
      `Day 1 · 0:09 · ${secondSpeaker}`,
      `Day 2 · 0:04 · ${firstSpeaker}`,
      `Day 2 · 0:09 · ${secondSpeaker}`,
    ];
    for (const [place, label] of labels.entries()) {
      await expect(
        results.nth(place).getByText(label, { exact: true })
      ).toBeVisible();
    }

    const firstDayAudio = await playerSource(page);
    // From the top of the page, Day 2 is below the list and Day 1, so going to a
    // result on it has to bring it into view.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(hearingDay(page, 2)).not.toBeInViewport();
    await results.nth(2).getByRole("button").click();
    await expectCount(page, "Result 3 of 4");
    await expectInPlayerAtResult(page, 2);
    await expect.poll(() => playerSource(page)).not.toBe(firstDayAudio);
    await expectCuedAt(page, 4.5 - LEAD_IN_SECONDS);

    await searchStrip(page).getByRole("button", { name: "Next" }).click();
    await expectCount(page, "Result 4 of 4");
    await expectInPlayerAtResult(page, 2);
    await expectCuedAt(page, 9.5 - LEAD_IN_SECONDS);

    await searchStrip(page).getByRole("button", { name: "Next" }).click();
    await expectCount(page, "Result 1 of 4");
    await expectInPlayerAtResult(page, 1);
    await expect.poll(() => playerSource(page)).toBe(firstDayAudio);
    await expectCuedAt(page, 4.5 - LEAD_IN_SECONDS);
  });
});

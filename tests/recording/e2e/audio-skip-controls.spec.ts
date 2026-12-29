import type { Page } from "@playwright/test";
import { expect, test } from "../../e2e/support/preview-user";
import { openRecording } from "../../e2e/support/recordings";

// TODO(workspace-23) (2026-12-18, DIAAT-557): retarget to the workspace route at the cutover. The
// workspace player names them "Back 10 seconds" and "Forward 10 seconds" (what they show) and adds a
// "Position in recording" slider (was "Audio timeline"); check the selectors then. See
// decisions/workspace-6-transcript-player-toolbar.md.

// E2E coverage for the -10s / +10s audio skip controls (DIAAT-238), on a
// recording the setup uploaded: 30 seconds of audio.

const SEEK_STEP = 10;
// Playback keeps advancing between a click and the position read, so exact
// equality would be flaky — allow a small drift while still proving the
// seek landed where expected.
const TOLERANCE = 1.5;

function audioCurrentTime(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector("audio");
    return el ? el.currentTime : Number.NaN;
  });
}

function audioDuration(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector("audio");
    return el ? el.duration : Number.NaN;
  });
}

function audioPaused(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const el = document.querySelector("audio");
    return el ? el.paused : true;
  });
}

test.describe("Audio skip controls (-10s / +10s)", () => {
  test("skips back and forward by 10s, clamps at bounds, and keeps playing", async ({
    page,
  }) => {
    await openRecording(page, "audio-skip-controls");

    const back = page.getByRole("button", { name: /skip back 10 seconds/i });
    const forward = page.getByRole("button", {
      name: /skip forward 10 seconds/i,
    });
    await expect(back).toBeVisible();
    await expect(forward).toBeVisible();

    // Wait for the <audio> element's metadata so duration/currentTime are
    // meaningful before we start seeking.
    await expect
      .poll(async () => await audioDuration(page), { timeout: 15_000 })
      .toBeGreaterThan(0);
    const duration = await audioDuration(page);

    // --- Deterministic seeks while paused: currentTime is set exactly, no
    // playback drift, so we can assert precise clamped positions. ---
    expect(await audioCurrentTime(page)).toBeCloseTo(0, 0);

    // +10s from the start -> min(duration, 10).
    await forward.click();
    const expectedForward = Math.min(duration, SEEK_STEP);
    await expect
      .poll(async () => await audioCurrentTime(page))
      .toBeGreaterThan(expectedForward - TOLERANCE);
    expect(await audioCurrentTime(page)).toBeLessThan(
      expectedForward + TOLERANCE
    );

    // -10s back down -> clamps at 0, never negative.
    await back.click();
    await back.click();
    await expect
      .poll(async () => await audioCurrentTime(page))
      .toBeLessThan(TOLERANCE);
    expect(await audioCurrentTime(page)).toBeGreaterThanOrEqual(0);

    // --- Seek while playing: playback must continue from the new position. ---
    // Only meaningful when the audio is comfortably longer than one skip
    // step; otherwise a +10s jump immediately clamps to the end (and
    // playback would legitimately stop), so there's nothing to assert.
    if (duration <= SEEK_STEP + 5) {
      test.info().annotations.push({
        type: "skip-detail",
        description: `Audio too short (${duration}s) to test seek-while-playing`,
      });
      return;
    }

    const playPause = page.getByRole("button", { name: /^play$/i });
    await playPause.click();
    // Confirm real playback is advancing.
    await expect
      .poll(async () => await audioCurrentTime(page), { timeout: 5_000 })
      .toBeGreaterThan(0.5);

    // A +10s jump while playing should move forward (clamped to duration)
    // and keep playing.
    const before = await audioCurrentTime(page);
    await forward.click();
    const expectedPlaying = Math.min(duration, before + SEEK_STEP);
    await expect
      .poll(async () => await audioCurrentTime(page))
      .toBeGreaterThan(expectedPlaying - TOLERANCE);
    expect(await audioPaused(page)).toBe(false);
  });
});

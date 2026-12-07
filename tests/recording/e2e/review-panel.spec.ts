import { expect, test } from "../../e2e/support/preview-user";
import { openRecording } from "../../e2e/support/recordings";

// DIAAT-236: the "Needs review" / accuracy sidebar must stay in view while
// the user scrolls a long transcript (potentially ~15,000 words), instead
// of scrolling off the top of the page.
//
// It needs a long transcript with segments below the review threshold. A preview
// transcribes every recording to two short segments (the Speech stub's fixed
// transcript), so it waits for the stub to offer a long one.

test.describe("Review panel stays visible while scrolling", () => {
  test.fixme(
    true,
    "Needs a long transcript with segments to review: the Speech stub's fixed transcript has two short ones"
  );

  test("the review panel remains within the viewport after scrolling to the bottom", async ({
    page,
  }) => {
    await openRecording(page, "review-panel");

    // The sidebar only renders once accuracy data is present.
    const panel = page.getByRole("heading", { name: /needs review/i });
    await expect(panel).toBeVisible();

    const sidebar = page.locator("aside").filter({ has: panel });
    await expect(sidebar).toBeVisible();

    const viewport = page.viewportSize();
    if (!viewport) throw new Error("viewport size unavailable");

    // Sanity check: the transcript must actually be long enough that a
    // non-sticky sidebar would scroll out of view — otherwise this test
    // would pass trivially and prove nothing.
    const scrollHeight = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    expect(scrollHeight).toBeGreaterThan(viewport.height * 2);

    // Scroll to the very bottom of the (very long) transcript.
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight)
    );
    // Let the sticky reposition settle.
    await page.waitForTimeout(200);

    // The sidebar must still be within the viewport bounds — i.e. it stuck
    // rather than scrolling away with the transcript.
    const box = await sidebar.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeLessThan(viewport.height);
    // Its top edge should be pinned near the top of the viewport (it sticks
    // just below the audio player bar), not pushed off the bottom.
    expect(box.y).toBeLessThan(viewport.height / 2);

    // And Playwright agrees it's visible after the scroll.
    await expect(panel).toBeInViewport();
  });
});

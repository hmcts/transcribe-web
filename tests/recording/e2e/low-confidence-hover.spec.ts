import { expect, test } from "../../e2e/support/preview-user";
import { openRecording, transcriptTextbox } from "../../e2e/support/recordings";

// Exercises the DIAAT-233 hover popup that explains why a word was flagged
// low-confidence, on a recording the setup uploaded: a preview's transcript has
// one low-confidence (orange-underlined) word. Hovering takes no action, so this
// test does not mutate state and is safe to re-run.

test.describe("Low-confidence hover popup", () => {
  test("hovering a low-confidence word explains why it was flagged, and dismisses on mouse-out", async ({
    page,
  }) => {
    await openRecording(page, "low-confidence-hover");

    await expect(
      page.getByRole("heading", { name: "Transcript", exact: true })
    ).toBeVisible();

    // The first low-confidence (orange) word/phrase in the transcript.
    const lowConfidenceWord = page.locator("p [data-low-confidence]").first();
    await expect(lowConfidenceWord).toBeVisible();

    // No popup until the clerk hovers.
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    await lowConfidenceWord.hover();

    // The popup appears and explains the problem (always includes a
    // confidence figure; the "Azure also heard" section only when Azure
    // returned alternate readings).
    const popup = page.getByRole("tooltip");
    await expect(popup).toBeVisible();
    await expect(popup).toContainText(/low confidence/i);
    await expect(popup).toContainText(/%/);

    // Purely informational: hovering must not open the inline editor.
    await expect(transcriptTextbox(page)).toHaveCount(0);

    // Dismisses cleanly on mouse-out.
    await page
      .getByRole("heading", { name: "Transcript", exact: true })
      .hover();
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    // Click-to-resolve is still intact after hovering. DIAAT-234 changed the
    // click to open a resolve menu when the word has alternatives (Edit is one
    // step in), while a word with none opens the inline editor directly — so
    // accept either outcome here.
    await lowConfidenceWord.click();
    const resolveMenu = page.getByRole("menu", { name: /resolve/i });
    // Wait for the click to settle into either outcome before branching, so
    // the isVisible() check isn't racing React's render.
    await expect(resolveMenu.or(transcriptTextbox(page))).toBeVisible();
    if (await resolveMenu.isVisible()) {
      await page.getByRole("menuitem", { name: /edit/i }).click();
    }
    await expect(transcriptTextbox(page)).toBeVisible();
  });
});

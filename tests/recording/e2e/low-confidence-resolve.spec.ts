import type { Page } from "@playwright/test";
import { expect, test } from "../../e2e/support/preview-user";
import { openRecording } from "../../e2e/support/recordings";

// Exercises the DIAAT-234 click-to-resolve menu, on a recording the setup uploaded.
// Each test needs one kind of low-confidence word, with Azure alternatives or
// without, and skips on the other. A preview's Speech stub gives no alternatives, so
// the two that need them wait for a transcript with some. Picking a suggested
// alternative mutates the job, so the tests run in order.

/** The word's editor, and not the page's other boxes (the hearing's date, for one). */
const editorBox = (page: Page) =>
  page.getByRole("dialog", { name: "Edit text" }).getByRole("textbox");

/** True if the word offered the resolve menu, false if it opened the editor. */
async function clickLowConfidenceWord(page: Page): Promise<boolean> {
  const lowConfidenceWord = page.locator("p [data-low-confidence]").first();
  await expect(lowConfidenceWord).toBeVisible();
  await lowConfidenceWord.click();
  const menu = page.getByRole("menu", { name: /resolve/i });
  await expect(menu.or(editorBox(page))).toBeVisible();
  return menu.isVisible();
}

const NO_ALTERNATIVES =
  "This preview's Speech gave the low-confidence word no alternatives to offer";
const ALTERNATIVES =
  "This preview's Speech gave the low-confidence word alternatives";

test.describe("Low-confidence click-to-resolve menu", () => {
  test.describe.configure({ mode: "serial" });

  test("clicking a low-confidence word with alternatives opens a menu offering Edit and Suggested", async ({
    page,
  }) => {
    await openRecording(page, "low-confidence-resolve");

    // No menu until the clerk clicks (hover is informational only — DIAAT-233).
    await expect(page.getByRole("menu", { name: /resolve/i })).toHaveCount(0);

    test.skip(!(await clickLowConfidenceWord(page)), NO_ALTERNATIVES);

    const menu = page.getByRole("menu", { name: /resolve/i });
    await expect(menu).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /edit/i })).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: /suggested/i })
    ).toBeVisible();

    // Edit preserves today's inline text box.
    await page.getByRole("menuitem", { name: /edit/i }).click();
    await expect(editorBox(page)).toBeVisible();
    // Cancel out without changing anything.
    await page.getByRole("button", { name: /cancel/i }).click();
    await expect(editorBox(page)).toHaveCount(0);
  });

  test("picking a suggested alternative applies it as a correction that persists in history", async ({
    page,
  }) => {
    await openRecording(page, "low-confidence-resolve");
    test.skip(!(await clickLowConfidenceWord(page)), NO_ALTERNATIVES);

    await page.getByRole("menuitem", { name: /suggested/i }).click();
    const suggestions = page.getByRole("menu", {
      name: /suggested alternatives/i,
    });
    await expect(suggestions).toBeVisible();

    // Pick the first offered alternate reading and remember its phrase. The
    // phrase and the confidence % are separate spans, so read just the phrase
    // span rather than parsing the combined text with a regex.
    const firstCandidate = suggestions.getByRole("menuitem").first();
    const phrase = (
      (await firstCandidate.locator("span").first().textContent()) ?? ""
    )
      .replace(/[“”"]/g, "")
      .trim();
    // Fail loudly if phrase extraction breaks (e.g. a DOM change), rather than
    // letting the history assertion below be silently skipped.
    expect(phrase).not.toBe("");
    await firstCandidate.click();

    // The correction is saved exactly like a typed one: the segment now shows
    // an "Edited" badge and the change appears in the change-history panel.
    await expect(page.getByText("Edited").first()).toBeVisible();

    await page
      .getByLabel(/view edit history/i)
      .first()
      .click();
    await expect(page.getByText(/change history/i).first()).toBeVisible();
    // The applied phrase shows as the new value. Match it as a plain-string
    // substring (exact: false) so transcript text containing regex
    // metacharacters can't break or destabilise the assertion.
    await expect(
      page.getByText(phrase, { exact: false }).first()
    ).toBeVisible();
  });

  test("a low-confidence word without alternatives skips the menu and opens Edit directly", async ({
    page,
  }) => {
    await openRecording(page, "low-confidence-resolve");
    test.skip(await clickLowConfidenceWord(page), ALTERNATIVES);

    // No resolve menu — straight to the inline editor, preserving today's
    // behaviour. Scoped by name so unrelated menus elsewhere on the page
    // (e.g. header dropdowns) can't make this flaky.
    await expect(page.getByRole("menu", { name: /resolve/i })).toHaveCount(0);
    await expect(editorBox(page)).toBeVisible();
  });
});

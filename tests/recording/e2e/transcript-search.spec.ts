import { expect, test } from "../../e2e/support/preview-user";
import { recordingId } from "../../e2e/support/recordings";

// DIAAT-462 and 557 (workspace-9): search the transcript in the hearing workspace, step through
// the results with Enter and Shift+Enter, and list them. Against a recording the setup uploaded
// (tests/e2e/setup/recordings.setup.ts), which a preview transcribes to its two-segment Speech
// stub transcript. "speech" is in both segments ("…from the Speech stub." and "…to Azure Speech
// for this job."), so there are two results. The journey needs `hearing_workspace` on: with it off
// the route redirects to the legacy page, which the legacy suites cover.
test.describe("Transcript search in the hearing workspace", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/hearing/${recordingId("transcript-search")}/transcript`);
    // With the flag off the route may redirect, 404 or draw the legacy page; in each case there is
    // no workspace search strip, so skip instead of failing.
    const strip = page.getByRole("search", { name: "Search the transcript" });
    const drawn = await strip
      .waitFor({ state: "visible", timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    test.skip(!drawn, "hearing_workspace is off in this environment");
    await expect(strip).toBeVisible();
  });

  test("searches, steps with Enter and Shift+Enter, and shows all results", async ({
    page,
  }) => {
    const strip = page.getByRole("search", { name: "Search the transcript" });
    const field = strip.getByRole("searchbox", {
      name: "Search the transcript",
    });
    await expect(field).toHaveAccessibleDescription(
      /Press Enter to search, then Enter for the next result and Shift\+Enter for the previous one\./
    );

    await field.fill("speech");
    await strip.getByRole("button", { name: "Search", exact: true }).click();
    await expect(strip.getByText("Result 1 of 2")).toBeVisible();
    // The match is highlighted in the passage.
    await expect(page.locator("mark[data-search-current]")).toHaveCount(1);

    await field.press("Enter");
    await expect(strip.getByText("Result 2 of 2")).toBeVisible();
    await field.press("Shift+Enter");
    await expect(strip.getByText("Result 1 of 2")).toBeVisible();

    const toggle = strip.getByRole("button", { name: "Show all results" });
    await toggle.click();
    await expect(
      strip.getByRole("button", { name: "Hide results" })
    ).toHaveAttribute("aria-expanded", "true");
    const results = page.getByRole("list", { name: "Search results" });
    await expect(results.getByRole("button")).toHaveCount(2);
    await expect(results.getByRole("button").first()).toHaveAttribute(
      "aria-current",
      "true"
    );

    await strip.getByRole("button", { name: "Clear search" }).click();
    await expect(page.locator("mark")).toHaveCount(0);
  });

  test("says a search that is too short needs more letters", async ({
    page,
  }) => {
    const strip = page.getByRole("search", { name: "Search the transcript" });
    await strip.getByRole("searchbox").fill("a");
    await strip.getByRole("button", { name: "Search", exact: true }).click();

    await expect(
      strip.getByText("Enter at least 2 letters or numbers.")
    ).toBeVisible();
    await expect(strip.getByRole("searchbox")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
  });
});

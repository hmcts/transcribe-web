import { expect, test } from "../../e2e/support/preview-user";
import {
  FIRST_SEGMENT_START,
  openRecording,
  SECOND_SEGMENT,
} from "../../e2e/support/recordings";

// Against a recording the setup uploaded (tests/e2e/setup/recordings.setup.ts), which a
// preview transcribes to its fixed two-segment transcript.
test.describe("Transcript page — known job", () => {
  test.beforeEach(async ({ page }) => {
    await openRecording(page, "transcript");
  });

  test("shows a heading with the job's case reference", async ({ page }) => {
    await expect(
      page.getByRole("heading", { level: 1, name: "e2e-transcript" })
    ).toBeVisible();
  });

  test("shows transcript segments", async ({ page }) => {
    await expect(page.getByText("2 segments")).toBeVisible();
    await expect(page.getByText(FIRST_SEGMENT_START)).toBeVisible();
    await expect(page.getByText(SECOND_SEGMENT)).toBeVisible();
  });

  test("shows the confidence sidebar", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Transcript confidence" })
    ).toBeVisible();
  });

  test("asks for the low-confidence words to be reviewed", async ({ page }) => {
    await expect(
      page.getByText(
        /words with a dotted underline had lower recognition confidence/i
      )
    ).toBeVisible();
  });

  test("back link returns to dashboard", async ({ page }) => {
    await page.getByRole("link", { name: /back to hearing list/i }).click();
    await expect(page).toHaveURL("/recording");
  });

  test("audio player controls are visible", async ({ page }) => {
    await expect(page.getByRole("button", { name: /play/i })).toBeVisible();
  });
});

test.describe("Transcript page — error states", () => {
  test("unknown job id shows 404 page", async ({ page }) => {
    await page.goto("/recording/jobs/does-not-exist");
    await expect(page.getByText(/transcript not found/i)).toBeVisible();
  });
});

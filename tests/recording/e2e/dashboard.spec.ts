import { expect, test } from "../../e2e/support/preview-user";
import {
  RECORDING_SECONDS,
  recordingFileName,
  SECOND_SEGMENT,
  silentWav,
} from "../../e2e/support/recordings";

// Against a preview's own API: the setup uploaded a recording of its own for these
// tests (tests/e2e/setup/recordings.setup.ts).

test.describe("Dashboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/recording");
  });

  test("page title is correct", async ({ page }) => {
    await expect(page).toHaveTitle(/Recording transcription/);
  });

  test("shows upload section", async ({ page }) => {
    await expect(page.getByText(/drag and drop an audio file/i)).toBeVisible();
  });

  test("upload button is initially disabled", async ({ page }) => {
    const btn = page.getByRole("button", {
      name: /transcribe a recording/i,
    });
    await expect(btn).toBeDisabled();
  });
});

test.describe("Dashboard with no recordings", () => {
  test("shows an empty state when there are no jobs yet", async ({ page }) => {
    // The preview user has recordings (the setup's), so the dashboard is given none.
    await page.route("**/api/hearings", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: { hearings: [] } })
        : route.continue()
    );
    await page.goto("/recording");

    // The full-history list is the "Uploads (N)" section (see app/page.tsx);
    // an earlier "All uploads" locator matched no markup and always failed.
    const uploadsSection = page
      .locator("section")
      .filter({ hasText: /^Uploads/ });
    await expect(
      uploadsSection.getByText(/no transcription jobs yet/i)
    ).toBeVisible();
  });
});

test.describe("Transcription run metadata popover", () => {
  const runDetails = `Transcription run details for ${recordingFileName("dashboard")}`;

  test("surfaces audio length, transcription time and model on the file name", async ({
    page,
  }) => {
    await page.goto("/recording");

    // The file name becomes an info trigger only once run metadata exists.
    // It is listed under both Transcripts and Uploads.
    const trigger = page.getByRole("button", { name: runDetails }).first();
    await expect(trigger).toBeVisible();

    // Metadata is not shown until the clerk interacts — no need to open the
    // transcript for it.
    await expect(page.getByText(/audio length/i)).toHaveCount(0);

    await trigger.click();

    // Popover reveals all three pieces of run metadata.
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/audio length/i)).toBeVisible();
    await expect(dialog.getByText(/transcription time/i)).toBeVisible();
    await expect(dialog.getByText(/^model$/i)).toBeVisible();

    // Clicking the file name shows metadata rather than navigating to the
    // transcript view.
    await expect(page).toHaveURL(/\/recording\/?$/);
  });

  // DIAAT-243: the Model row must show the server-resolved friendly name, and
  // must never leak the raw authenticated `model.self` URL (region host +
  // /models/base/<guid>) as visible text.
  test("shows the friendly model name and never the raw self URL", async ({
    page,
  }) => {
    await page.goto("/recording");

    await page.getByRole("button", { name: runDetails }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // The raw Azure model.self URL (an auth-only endpoint ending in a GUID)
    // must never be rendered — only a friendly name or a non-URL fallback
    // label. This is the core of the ticket.
    await expect(
      dialog.getByText(/cognitiveservices\.azure\.com\/speechtotext/i)
    ).toHaveCount(0);

    // The Model value is present and non-empty (friendly name or fallback).
    const modelValue = dialog.locator("dd").filter({ hasText: /\S/ }).last();
    await expect(modelValue).toBeVisible();

    // When a friendly name was resolved the popover offers a link to the
    // PUBLIC Speech docs — never to the authenticated endpoint.
    const docsLink = dialog.getByRole("link", {
      name: /about speech models/i,
    });
    if ((await docsLink.count()) > 0) {
      await expect(docsLink).toHaveAttribute("href", /learn\.microsoft\.com/);
    }
  });
});

// The whole round trip a clerk makes, through the page: upload, transcription by the
// preview's Speech, and the transcript.
test.describe("Upload a recording", () => {
  test("upload a recording and see its transcript appear", async ({ page }) => {
    test.setTimeout(5 * 60 * 1000);
    const fileName = `e2e-upload-${Date.now()}.wav`;
    await page.goto("/recording");

    await page.getByLabel("Audio file input").setInputFiles({
      name: fileName,
      mimeType: "audio/wav",
      buffer: silentWav(RECORDING_SECONDS),
    });
    await expect(page.getByText(`Selected: ${fileName}`)).toBeVisible();

    const submitBtn = page.getByRole("button", {
      name: /transcribe a recording/i,
    });
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    // Poll (via page reloads) until the job reaches COMPLETED and a
    // "View transcript" link shows up. Exits as soon as FAILED appears
    // instead of retrying blindly for the full timeout — a terminal FAILED
    // status will never turn into a pass.
    const row = page.locator("tr", { hasText: fileName }).first();
    await expect(row).toBeVisible({ timeout: 60_000 });
    const deadline = Date.now() + 4 * 60 * 1000;
    let text = "";
    while (Date.now() < deadline) {
      await page.reload();
      text = await row.innerText();
      if (/failed/i.test(text)) {
        throw new Error(`Job reached FAILED status:\n${text}`);
      }
      if (/view transcript/i.test(text)) break;
      await page.waitForTimeout(5000);
    }
    expect(text).toMatch(/view transcript/i);

    await row.getByRole("link", { name: /view transcript/i }).click();
    await expect(page).toHaveURL(/\/recording\/jobs\//);
    await expect(page.getByText(SECOND_SEGMENT)).toBeVisible();
  });
});

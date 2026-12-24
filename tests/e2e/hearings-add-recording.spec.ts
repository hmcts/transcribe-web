import type { Page } from "@playwright/test";
import { expect, test } from "./support/preview-user";
import { silentWav } from "./support/recordings";

// DIAAT-560b: Add a recording (/hearings/add-recording), against a preview's own
// API and its Speech stub, with redesign_hearings and redesign_add_recording on.
// The refusals are the live component's (tests/recording/e2e/upload-errors.spec.ts
// covers them on /recording); here one of them reaches the new page, and the
// page's own parts are checked: the fields, the summary, where it lands.
// Every file is made up.

// An empty ZIP: its first bytes are all the page needs to know one.
const ZIP = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x05, 0x06]),
  Buffer.alloc(18),
]);

const fileInput = (page: Page) => page.getByLabel("Audio file input");
const submit = (page: Page) =>
  page.getByRole("button", { name: "Upload and transcribe" });
// Each jurisdiction names it: "Case reference" unless its settings say otherwise (IAC's is "Hearing").
const caseReferenceField = (page: Page) =>
  page.getByRole("textbox", { name: /^(Case reference|Hearing)$/ });
// The form's message, not Next's route announcer, which is an alert too.
const message = (page: Page) =>
  page.getByRole("alert").filter({ has: page.getByRole("heading") });

const isUpload = (method: string, url: string) =>
  method === "POST" && new URL(url).pathname === "/api/upload";

function countUploads(page: Page): () => number {
  let posts = 0;
  page.on("request", (request) => {
    if (isUpload(request.method(), request.url())) posts += 1;
  });
  return () => posts;
}

const caseReference = () =>
  `E2E/560/${Date.now()}${Math.floor(Math.random() * 1000)}`;

test.describe("Add a recording (DIAAT-560b)", () => {
  test.beforeEach(async ({ page }) => {
    const flags = await page.request.get("/api/flags");
    test.skip(
      (await flags.json()).redesign_add_recording !== true,
      "redesign_add_recording is off on this server: there is no such page"
    );
    await page.goto("/hearings/add-recording");
  });

  test("shows the formats and the limits, and the chooser is a button a keyboard reaches", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { level: 1, name: "Add a recording" })
    ).toBeVisible();
    const choose = page.getByRole("button", { name: "Choose file" });
    await expect(choose).toBeVisible();
    await expect(choose).toHaveAccessibleDescription(
      /MP3, M4A, WAV, MP4, OGG or FLAC .* recordings up to \d+ hours?/
    );
    await choose.focus();
    await expect(choose).toBeFocused();
  });

  test("a ZIP renamed as a recording is refused before sending, and Dismiss returns to Choose file", async ({
    page,
  }) => {
    const uploads = countUploads(page);

    await fileInput(page).setInputFiles({
      name: "hearing.mp3",
      mimeType: "audio/mpeg",
      buffer: ZIP,
    });

    await expect(message(page)).toContainText(
      "This is a ZIP or other compressed file."
    );
    expect(uploads()).toBe(0);
    await message(page).getByRole("button", { name: "Dismiss" }).click();
    await expect(
      page.getByRole("button", { name: "Choose file" })
    ).toBeFocused();
  });

  test("an empty case reference gives the summary with a link to the field, and sends nothing", async ({
    page,
  }) => {
    const uploads = countUploads(page);
    await fileInput(page).setInputFiles({
      name: `e2e-560-${Date.now()}.wav`,
      mimeType: "audio/wav",
      buffer: silentWav(2),
    });
    await caseReferenceField(page).fill("");

    await submit(page).click();

    const summary = page.getByRole("alert").filter({
      has: page.getByRole("heading", { name: "There's a problem" }),
    });
    await expect(summary).toBeFocused();
    await expect(page).toHaveTitle(/^Error: Add a recording/);
    await summary.getByRole("link", { name: /^Enter the / }).click();
    await expect(caseReferenceField(page)).toBeFocused();
    expect(uploads()).toBe(0);
  });

  test("no sideways scroll at 320 px with a file chosen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await fileInput(page).setInputFiles({
      name: "a-long-file-name-that-should-wrap-rather-than-push-the-page-wider.wav",
      mimeType: "audio/wav",
      buffer: silentWav(2),
    });
    await expect(caseReferenceField(page)).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("a recording that is added lands on its hearing", async ({
    page,
    request,
  }) => {
    const reference = caseReference();
    await fileInput(page).setInputFiles({
      name: `e2e-560-${Date.now()}.wav`,
      mimeType: "audio/wav",
      buffer: silentWav(5),
    });
    await caseReferenceField(page).fill(reference);
    const answered = page.waitForResponse((response) =>
      isUpload(response.request().method(), response.url())
    );

    await submit(page).click();

    const response = await answered;
    expect(response.status()).toBe(201);
    const { job } = (await response.json()) as {
      job: { id: string; hearingId?: string };
    };
    await expect(page).toHaveURL(
      new RegExp(`/(recording/jobs|hearing)/${job.hearingId ?? job.id}`)
    );
    await request.delete(`/api/jobs/${job.id}`);
  });
});

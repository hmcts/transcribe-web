import type { Page } from "@playwright/test";
import { expect, test } from "../../e2e/support/preview-user";
import { silentWav } from "../../e2e/support/recordings";

// DIAAT-460: what the Recordings page says when a recording cannot be added,
// against a preview's own API and its Speech stub. Every file is made up.

// An empty ZIP: its first bytes are all the page needs to know one.
const ZIP = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x05, 0x06]),
  Buffer.alloc(18),
]);

const fileInput = (page: Page) => page.getByLabel("Audio file input");
const submit = (page: Page) =>
  page.getByRole("button", { name: "Transcribe a recording" });
const caseReferenceField = (page: Page) =>
  page.getByRole("textbox", { name: "Case reference", exact: true });
// The form's message, not Next's route announcer, which is an alert too.
const message = (page: Page) =>
  page.getByRole("alert").filter({ has: page.getByRole("heading") });

const isUpload = (method: string, url: string) =>
  method === "POST" && new URL(url).pathname === "/api/upload";

// How many times the page has sent POST /api/upload so far.
function countUploads(page: Page): () => number {
  let posts = 0;
  page.on("request", (request) => {
    if (isUpload(request.method(), request.url())) posts += 1;
  });
  return () => posts;
}

// A case reference of this run's own, to find the hearings it made by.
const caseReference = () =>
  `E2E/460/${Date.now()}${Math.floor(Math.random() * 1000)}`;

async function hearingsWith(
  request: import("@playwright/test").APIRequestContext,
  reference: string
): Promise<number> {
  const response = await request.get("/api/hearings");
  expect(response.status(), await response.text()).toBe(200);
  const { hearings } = (await response.json()) as {
    hearings: { caseReference: string }[];
  };
  return hearings.filter((hearing) => hearing.caseReference === reference)
    .length;
}

test.describe("A recording that cannot be added (DIAAT-460)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/recording");
  });

  test("a ZIP is refused before sending, saying to upload the recording inside it", async ({
    page,
  }) => {
    const uploads = countUploads(page);

    await fileInput(page).setInputFiles({
      name: "hearing.zip",
      mimeType: "application/zip",
      buffer: ZIP,
    });

    await expect(message(page).getByRole("heading")).toHaveText(
      "This file can't be uploaded"
    );
    await expect(message(page)).toContainText(
      "Open it on your computer and upload the recording inside it."
    );
    await expect(submit(page)).toBeDisabled();
    expect(uploads()).toBe(0);
  });

  test("a ZIP renamed as a recording is refused before sending", async ({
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
    await expect(page.getByText("Selected: hearing.mp3")).toHaveCount(0);
    expect(uploads()).toBe(0);
  });

  test("two files are refused together, asking for one at a time", async ({
    page,
  }) => {
    await fileInput(page).setInputFiles([
      { name: "day1.wav", mimeType: "audio/wav", buffer: silentWav(1) },
      { name: "day2.wav", mimeType: "audio/wav", buffer: silentWav(1) },
    ]);

    await expect(message(page)).toContainText(
      "Upload one recording at a time."
    );
    await expect(submit(page)).toBeDisabled();
  });

  test("a recording that is added clears the form, so that it is not sent twice", async ({
    page,
    request,
  }) => {
    const reference = caseReference();
    const fileName = `e2e-diaat-460-${Date.now()}.wav`;
    await fileInput(page).setInputFiles({
      name: fileName,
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
    const { job } = (await response.json()) as { job: { id: string } };
    await expect(page.getByText(`Selected: ${fileName}`)).toHaveCount(0);
    await expect(submit(page)).toBeDisabled();
    expect(await hearingsWith(request, reference)).toBe(1);
    await request.delete(`/api/jobs/${job.id}`);
  });

  // The gateway's timeout, played by Playwright: the real upload goes through
  // to the API, and the page is handed an error page of the edge's instead.
  test("a recording whose answer was lost is found after all, once", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const reference = caseReference();
    const fileName = `e2e-diaat-460-lost-${Date.now()}.wav`;
    let jobId = "";
    await page.route("**/api/upload", async (route) => {
      if (!isUpload(route.request().method(), route.request().url())) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      jobId = ((await response.json()) as { job: { id: string } }).job.id;
      await route.fulfill({
        status: 502,
        contentType: "text/html",
        body: "<html><body><h1>502 Bad Gateway</h1></body></html>",
      });
    });
    await fileInput(page).setInputFiles({
      name: fileName,
      mimeType: "audio/wav",
      buffer: silentWav(5),
    });
    await caseReferenceField(page).fill(reference);

    await submit(page).click();

    await expect(message(page)).toContainText(
      "Checking whether your recording arrived."
    );
    const found = page
      .getByRole("status")
      .filter({ hasText: "Your recording was added after all" });
    await expect(found).toBeVisible({ timeout: 30_000 });
    await expect(
      found.getByRole("link", { name: "Open the recording" })
    ).toHaveAttribute("href", `/recording/jobs/${jobId}`);
    expect(await hearingsWith(request, reference)).toBe(1);
    await request.delete(`/api/jobs/${jobId}`);
  });
});

import type { Page } from "@playwright/test";
import { expect, test } from "./support/preview-user";
import {
  fakeSpeechToken,
  SPEECH_SDK_OPTIONS,
  SPEECH_SOCKET_PATTERNS,
  silentSpeechService,
} from "./support/speech";

/**
 * DIAAT-297 and DIAAT-296 on the hearing workspace (DIAAT-547, workspace-15, D34): the same
 * acceptance criteria as record-speech-failure.spec.ts and record-autosave-failure.spec.ts, on
 * `/hearing/current/notes` and `/details`, where the controls are the dock's and the alarm is in
 * the shell's tab title. Those two specs stay as they are: while `hearing_workspace` is off,
 * `/record` is what users get (SD-23), and it must keep being tested as it is.
 *
 * The flag is answered in the browser (`/api/flags` with `hearing_workspace` on), so the page
 * under test is the workspace whatever the environment sets. Against a PR preview's own API; the
 * journeys project's fake microphone makes getUserMedia succeed.
 */

const LIVE_DRAFT = "**/api/live-draft";
const NOTES = "/hearing/current/notes";
const NOT_RECORDING_TITLE = "⚠ NOT RECORDING — check now";

const SEEDED_DRAFT = {
  transcript: {
    background: [
      {
        speaker: "Judge",
        text: "Seeded for the workspace e2e test.",
        timestamp: "00:00",
      },
    ],
    evidence: [],
    facts: [],
  },
  form_data: {},
  saved_at: new Date().toISOString(),
};

/** The workspace on, whatever the environment says; every other flag as the API gives it. */
async function workspaceOn(page: Page) {
  await page.route("**/api/flags", async (route) => {
    const response = await route.fetch();
    const body = (await response.json().catch(() => ({}))) as object;
    await route.fulfill({
      response,
      json: { ...body, dictation_enabled: true, hearing_workspace: true },
    });
  });
}

const dock = (page: Page) =>
  page.getByRole("region", { name: "Dictation controls" });
const banner = (page: Page) => page.getByTestId("record-alert-banner");

test.use(SPEECH_SDK_OPTIONS);

test.describe("Workspace dictation with a broken speech WebSocket path", () => {
  let blockedSpeechConnections = 0;

  test.beforeEach(async ({ page, baseURL }) => {
    blockedSpeechConnections = 0;
    await workspaceOn(page);
    await fakeSpeechToken(page, baseURL as string);
    await page.route(LIVE_DRAFT, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 404, body: "" })
        : route.continue()
    );
    for (const pattern of SPEECH_SOCKET_PATTERNS) {
      await page.routeWebSocket(pattern, (ws) => {
        blockedSpeechConnections += 1;
        ws.close();
      });
      await page.route(pattern, (route) => {
        blockedSpeechConnections += 1;
        return route.abort("connectionfailed");
      });
    }
    await page.goto(NOTES);
  });

  test.afterEach(async () => {
    // A page that never reached the socket (no microphone, no token) would show the same
    // banners and pass without exercising the blocked path.
    await expect
      .poll(() => blockedSpeechConnections, { timeout: 30_000 })
      .toBeGreaterThan(0);
  });

  test("shows a persistent, assertive banner and the alarm in the tab title, and stops claiming to record", async ({
    page,
  }) => {
    await dock(page)
      .getByRole("button", { name: /^Record/ })
      .click();

    await expect(banner(page)).toBeVisible({ timeout: 30_000 });
    await expect(banner(page)).toHaveAttribute("data-severity", "error");
    await expect(banner(page)).toHaveAttribute("role", "alert");
    await expect(banner(page)).toHaveAttribute("aria-live", "assertive");
    await expect(page).toHaveTitle(NOT_RECORDING_TITLE);
    await expect(page.getByTestId("speech-status-label")).toHaveText(
      /not recording/i
    );
    await expect(
      page.getByRole("button", { name: /dismiss this message/i })
    ).toHaveCount(0);
  });

  test("keeps the banner, the alarm and the recording when the judge moves to Details and back", async ({
    page,
  }) => {
    await dock(page)
      .getByRole("button", { name: /^Record/ })
      .click();
    await expect(banner(page)).toBeVisible({ timeout: 30_000 });

    await page
      .getByRole("link", { name: /^Details/ })
      .first()
      .click();
    await page.waitForURL("**/hearing/current/details");
    // No question, no pause: moving inside the hearing is not leaving it (SD-22).
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(banner(page)).toBeVisible();
    await expect(page).toHaveTitle(NOT_RECORDING_TITLE);
    // Still recording: the dock's button is named Pause. It is not a toggle, so it carries no
    // aria-pressed (the name says the state, 4.1.2).
    const pause = dock(page).getByRole("button", { name: /^Pause/ });
    await expect(pause).toBeVisible();
    expect(await pause.getAttribute("aria-pressed")).toBeNull();

    await page
      .getByRole("link", { name: /^Notes/ })
      .first()
      .click();
    await page.waitForURL("**/hearing/current/notes");
    await expect(banner(page)).toBeVisible();
    await expect(page).toHaveTitle(NOT_RECORDING_TITLE);
  });

  test("keeps warning after the judge pauses, and the title goes back to the tab's own", async ({
    page,
  }) => {
    await dock(page)
      .getByRole("button", { name: /^Record/ })
      .click();
    await expect(banner(page)).toBeVisible({ timeout: 30_000 });

    await dock(page)
      .getByRole("button", { name: /^Pause/ })
      .click();

    await expect(
      page.getByText(/Recording failed during this session/i)
    ).toBeVisible();
    await expect(page).not.toHaveTitle(NOT_RECORDING_TITLE);
    // It can be dismissed once nothing is being lost now.
    await page.getByRole("button", { name: /dismiss this message/i }).click();
    await expect(banner(page)).toHaveCount(0);
  });

  test("asks before a link leaves the hearing while recording", async ({
    page,
  }) => {
    await dock(page)
      .getByRole("button", { name: /^Record/ })
      .click();
    await expect(banner(page)).toBeVisible({ timeout: 30_000 });

    // The redesigned footer's Help, or the live sidebar's Decisions.
    await page
      .locator('footer a[href="/help"], a[href="/decisions"]')
      .first()
      .click();
    const dialog = page.getByRole("alertdialog", {
      name: "You're still recording",
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Keep recording" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/hearing\/current\/notes/);
  });
});

test.describe("Workspace dictation with live-draft saving broken", () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await workspaceOn(page);
    await fakeSpeechToken(page, baseURL as string);
    await silentSpeechService(page);
  });

  /** Get a transcript onto the page so autosave has something to write, and record. */
  async function seedTranscriptAndRecord(page: Page) {
    await page.route(LIVE_DRAFT, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 200, json: SEEDED_DRAFT })
        : route.continue()
    );
    await page.goto(NOTES);
    await page.getByRole("button", { name: "Restore" }).click();
    await dock(page)
      .getByRole("button", { name: /^Record/ })
      .click();
    await expect(page.getByTestId("save-status-label")).toHaveText(/^Saved /, {
      timeout: 30_000,
    });
  }

  test("warns persistently when saves start failing, on Details too, and clears on recovery", async ({
    page,
  }) => {
    await seedTranscriptAndRecord(page);

    await page.route(LIVE_DRAFT, (route) => route.abort("connectionfailed"));
    await dock(page)
      .getByRole("button", { name: /^Pause/ })
      .click();

    await expect(banner(page)).toBeVisible({ timeout: 30_000 });
    await expect(banner(page)).toHaveAttribute("data-kind", "autosave-failing");
    await expect(banner(page)).toHaveAttribute("role", "alert");
    await expect(
      page.getByText(/Your transcript is not being saved/i)
    ).toBeVisible();
    await expect(page.getByTestId("save-status-label")).toHaveText("Not saved");
    await expect(
      page.getByRole("button", { name: /dismiss this message/i })
    ).toHaveCount(0);

    await page
      .getByRole("link", { name: /^Details/ })
      .first()
      .click();
    await page.waitForURL("**/hearing/current/details");
    await expect(banner(page)).toBeVisible();

    await page.unroute(LIVE_DRAFT);
    await expect(banner(page)).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("save-status-label")).toHaveText(/^Saved /);
  });

  test("prompts re-authentication when the backend rejects our identity", async ({
    page,
  }) => {
    await page.route("**/.auth/refresh", (route) =>
      route.fulfill({ status: 401, body: "" })
    );
    await seedTranscriptAndRecord(page);

    await page.route(LIVE_DRAFT, (route) =>
      route.fulfill({ status: 401, body: "" })
    );
    await dock(page)
      .getByRole("button", { name: /^Pause/ })
      .click();

    await expect(banner(page)).toBeVisible({ timeout: 30_000 });
    await expect(banner(page)).toHaveAttribute("data-kind", "auth-expired");
    // In this banner: the shell's own signed-out banner has the link as well.
    await expect(banner(page).getByText(/sign in again/i)).toBeVisible();
  });
});

test.describe("Workspace dictation when the restore lookup fails", () => {
  test.beforeEach(async ({ page }) => {
    await workspaceOn(page);
  });

  test("reports a failed lookup as a failure, not as an absent draft", async ({
    page,
  }) => {
    await page.route(LIVE_DRAFT, (route) =>
      route.request().method() === "GET"
        ? route.abort("connectionfailed")
        : route.continue()
    );
    await page.goto(NOTES);

    await expect(banner(page)).toBeVisible({ timeout: 30_000 });
    await expect(banner(page)).toHaveAttribute(
      "data-kind",
      "draft-restore-failed"
    );
    await expect(
      page.getByText(/could not check for an unsaved transcript/i)
    ).toBeVisible();
  });

  test("stays silent when the user genuinely has no draft", async ({
    page,
  }) => {
    await page.route(LIVE_DRAFT, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 404, body: "" })
        : route.continue()
    );
    await page.goto(NOTES);
    await expect(dock(page)).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });
});

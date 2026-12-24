import { existsSync, readFileSync } from "node:fs";
import {
  type APIRequestContext,
  type Browser,
  test as base,
  devices,
  expect,
  type Page,
} from "@playwright/test";

// Written by the setup projects (tests/e2e/setup), read by the tests after them.
export const STATE_DIR = "tests/e2e/.state";
export const JUDGE_STATE = `${STATE_DIR}/judge.json`;

export const SESSION_COOKIE = "transcribe_session";
export const PREVIEW_USER_EMAIL = "preview-user@preview.platform.hmcts.net";
/** Saved by the setup, so the record page does not ask the preview user for a name. */
export const PREVIEW_JUDGE_NAME = "Judge Preview";

// The chooser's buttons for the preview user, who holds every role: "<where> as <role>" on the
// live chooser. The redesigned one says "<Role> in <where>": `chooseWorkingAs` presses either.
export const AS_JUDGE = "Immigration and Asylum Chamber as judge";
export const AS_JURISDICTION_ADMINISTRATOR =
  "Immigration and Asylum Chamber as jurisdiction administrator";
export const AS_LEGAL_TEXT_MANAGER =
  "Immigration and Asylum Chamber as legal text manager";
export const AS_SUPER_ADMINISTRATOR =
  "All jurisdictions as jurisdiction super administrator";
export const AS_SYSTEM_ADMINISTRATOR =
  "All jurisdictions as system administrator";

export const NEEDS_PREVIEW_SIGN_IN =
  "Needs the preview user's sign-in (/auth/preview-login), which only PR previews offer";

/**
 * A PR preview signs a browser in as the API's preview user, with no Entra. Other
 * environments sign in through Entra only, so the setup leaves the state empty there
 * and the tests that need a signed-in user skip themselves.
 */
export function previewSignInOffered(): boolean {
  if (!existsSync(JUDGE_STATE)) return false;
  const state = JSON.parse(readFileSync(JUDGE_STATE, "utf8")) as {
    cookies: { name: string }[];
  };
  return state.cookies.some((cookie) => cookie.name === SESSION_COOKIE);
}

/**
 * For tests that work as the preview user: they skip where previews' sign-in is not
 * offered. `page` and `request` share the setup's session, working as a judge; a test
 * that switches role uses `ownSession` (or a new browser context) instead.
 */
export const test = base.extend<{
  previewUser: undefined;
  ownSession: APIRequestContext;
}>({
  previewUser: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern.
    async ({}, use, testInfo) => {
      testInfo.skip(!previewSignInOffered(), NEEDS_PREVIEW_SIGN_IN);
      await use(undefined);
    },
    { auto: true },
  ],
  // Signing in again ends the session the browser had (/auth/preview-login), so
  // this one starts with no cookies, never the setup's.
  ownSession: async ({ playwright, baseURL }, use) => {
    const request = await playwright.request.newContext({
      baseURL,
      storageState: { cookies: [], origins: [] },
    });
    await signInRequest(request);
    await use(request);
    await request.dispose();
  },
});

export { expect };

/** For a browser that has not answered the cookie banner yet: a new one has not. */
export async function rejectAdditionalCookies(page: Page): Promise<void> {
  const banner = page.getByRole("region", { name: "Cookies on BenchNotes" });
  await banner.getByRole("button", { name: "Reject analytics" }).click();
  await banner.getByRole("button", { name: "Hide cookie message" }).click();
  await expect(banner).toHaveCount(0);
}

/** On the chooser a signed-in user with more than one role is shown. */
export async function chooseWorkingAs(
  page: Page,
  workingAs: string
): Promise<void> {
  // The live heading, or the redesigned picker's (`redesign_front_door`, shell-15).
  const chooser = page.getByRole("heading", {
    name: /^(Choose where and as what you are working|Where are you working today\?)$/,
  });
  await expect(chooser).toBeVisible();
  const [where, role] = workingAs.split(" as ");
  await page
    .getByRole("button", {
      name: new RegExp(`^(${where} as ${role}|${role} in ${where})$`, "i"),
    })
    .click();
  await expect(chooser).toHaveCount(0);
}

/**
 * A new browser, for a test that switches role. Playwright gives a context created
 * in a test the project's options, the setup's storage state among them, and signing
 * in again would end that session for every other test: so it starts empty.
 */
export async function newBrowserSession(
  browser: Browser,
  baseURL: string | undefined
): Promise<Page> {
  const context = await browser.newContext({
    ...devices["Desktop Chrome"],
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  return context.newPage();
}

/** For a browser from newBrowserSession: signing in ends the session the browser had. */
export async function signInWorkingAs(
  page: Page,
  workingAs: string
): Promise<void> {
  await page.goto("/auth/preview-login?returnTo=%2F");
  await rejectAdditionalCookies(page);
  await chooseWorkingAs(page, workingAs);
}

export async function signInRequest(request: APIRequestContext): Promise<void> {
  const signIn = await request.get("/auth/preview-login?returnTo=%2F", {
    maxRedirects: 0,
  });
  expect(signIn.status(), await signIn.text()).toBe(307);
}

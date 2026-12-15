import { mkdirSync } from "node:fs";
import { expect, test as setup } from "@playwright/test";
import {
  AS_JUDGE,
  chooseWorkingAs,
  JUDGE_STATE,
  PREVIEW_JUDGE_NAME,
  rejectAdditionalCookies,
  STATE_DIR,
} from "../support/preview-user";

setup("sign the preview user in, working as a judge", async ({ page }) => {
  mkdirSync(STATE_DIR, { recursive: true });
  const signIn = await page.goto("/auth/preview-login?returnTo=%2F");
  if (signIn?.status() === 404) {
    await page.context().storageState({ path: JUDGE_STATE });
    setup.info().annotations.push({
      type: "sign-in",
      description: "No preview sign-in here, so the tests that need it skip",
    });
    return;
  }
  await rejectAdditionalCookies(page);
  await chooseWorkingAs(page, AS_JUDGE);
  // A judge with no name saved is asked for one on the record page (a dialog
  // over it), so the preview user answers it once, as a judge would.
  const named = await page.request.post("/api/user", {
    data: { preferred_name: PREVIEW_JUDGE_NAME },
  });
  expect(named.status(), await named.text()).toBe(200);
  await page.context().storageState({ path: JUDGE_STATE });
});

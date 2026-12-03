import { mkdirSync } from "node:fs";
import { test as setup } from "@playwright/test";
import {
  AS_JUDGE,
  chooseWorkingAs,
  JUDGE_STATE,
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
  await page.context().storageState({ path: JUDGE_STATE });
});

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { A11yPersona } from "../../a11y/routes";
import {
  AXE_TAGS,
  type AxeViolation,
  type Baseline,
  isMissingModule,
  previewWorkingAs,
  type SignInProblem,
  signInSkipReason,
} from "../../a11y/scan-rules";
import { type A11ySeed, seedAnswer } from "../../a11y/seeds";
import { chooseWorkingAs } from "../support/preview-user";

export const AXE_MISSING =
  "axe is not installed: see decisions/shell-1-a11y-harness.md";
export const SIGNED_OUT_NEEDS_LOGIN =
  "signed-out layout needs a server with login on (set A11Y_SIGNED_OUT=1 when it is)";
export const BASELINE_FILE = join(__dirname, "../../a11y/legacy-baseline.json");

/** The gate must not be silently off in the pipeline: with this set, no axe is a failure. */
export const AXE_REQUIRED = process.env.A11Y_REQUIRE_AXE === "1";
/** The server has login on, so a browser with no session sees the public layout. */
export const SIGNED_OUT_SERVED = process.env.A11Y_SIGNED_OUT === "1";
export const UPDATE_BASELINE = process.env.A11Y_UPDATE_BASELINE === "1";

interface AxeBuilderLike {
  withTags(tags: string[]): AxeBuilderLike;
  analyze(): Promise<{ violations: AxeViolation[] }>;
}
export type AxeBuilderConstructor = new (options: {
  page: Page;
}) => AxeBuilderLike;

/**
 * @axe-core/playwright is not a dependency yet (conventions forbid adding one
 * here), so it is loaded by a name the compiler cannot see. undefined: it is
 * not installed. Any other failure to load it is real and is thrown.
 */
export async function loadAxeBuilder(): Promise<
  AxeBuilderConstructor | undefined
> {
  const name = "@axe-core/playwright";
  try {
    const loaded = await import(name);
    // CJS interop can put the class at default.default, default or AxeBuilder;
    // take the first that is a constructor and say so if none is.
    const found = [
      loaded.default?.default,
      loaded.default,
      loaded.AxeBuilder,
    ].find((candidate) => typeof candidate === "function");
    if (!found) {
      throw new Error(
        `${name} loaded, but no AxeBuilder constructor was found in it (looked at default.default, default and AxeBuilder): its export shape has changed, fix loadAxeBuilder in tests/e2e/a11y/support.ts`
      );
    }
    return found as AxeBuilderConstructor;
  } catch (error) {
    const code = (error as { code?: string }).code;
    // Only the package itself missing means "not installed": axe-core missing
    // under an installed @axe-core/playwright is a broken install, so it throws.
    if (
      (code === "MODULE_NOT_FOUND" || code === "ERR_MODULE_NOT_FOUND") &&
      isMissingModule(error, name)
    ) {
      return undefined;
    }
    throw error;
  }
}

/** Runs axe with the five tags the build fails on and returns its violations. */
export async function scan(
  page: Page,
  AxeBuilder: AxeBuilderConstructor
): Promise<AxeViolation[]> {
  const results = await new AxeBuilder({ page })
    .withTags([...AXE_TAGS])
    .analyze();
  return results.violations;
}

export function readBaseline(): Baseline {
  try {
    return JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as Baseline;
  } catch {
    return {};
  }
}

/** Run with --workers=1 (yarn test:a11y:scan does): two writers would lose a key. */
export function recordBaseline(key: string, count: number): void {
  const baseline = readBaseline();
  baseline[key] = count;
  const sorted = Object.fromEntries(
    Object.entries(baseline).sort(([a], [b]) => a.localeCompare(b))
  );
  writeFileSync(BASELINE_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
}

const BANNER_TIMEOUT = 5_000;
const CHOOSER_TIMEOUT = 15_000;

/**
 * A browser that has not answered the cookie banner yet sees it over the page.
 * The banner renders after hydration, so this waits a short while for it, and
 * tolerates one that never comes (a browser that already answered).
 */
export async function dismissCookieBanner(page: Page): Promise<void> {
  const banner = page.getByRole("region", { name: "Cookies on BenchNotes" });
  try {
    await banner.waitFor({ state: "visible", timeout: BANNER_TIMEOUT });
  } catch {
    return;
  }
  await banner.getByRole("button", { name: "Reject analytics" }).click();
  await banner.getByRole("button", { name: "Hide cookie message" }).click();
  await expect(banner).toHaveCount(0);
}

/**
 * Signs the browser in as a persona and returns undefined, or says why that
 * cannot be done here by design (the caller skips). A sign-in that is broken
 * (dev login refused, no preview login, the chooser never shown) skips too,
 * except with A11Y_REQUIRE_AXE=1, where it throws (signInSkipReason).
 * "signed-out" signs nothing in.
 * With NEXT_PUBLIC_DEV_LOGIN=true the seeded persona signs in at
 * /auth/dev-login; otherwise the preview user does, working as the role the
 * persona stands for (chooseWorkingAs in tests/e2e/support/preview-user.ts).
 */
export async function signInAs(
  page: Page,
  persona: A11yPersona
): Promise<string | undefined> {
  const problem = await trySignIn(page, persona);
  return problem ? signInSkipReason(problem, AXE_REQUIRED) : undefined;
}

async function trySignIn(
  page: Page,
  persona: A11yPersona
): Promise<SignInProblem | undefined> {
  if (persona === "signed-out") return undefined;
  if (process.env.NEXT_PUBLIC_DEV_LOGIN === "true") {
    const params = new URLSearchParams({ persona, returnTo: "/" });
    const response = await page.goto(`/auth/dev-login?${params}`);
    if (response && response.status() >= 400) {
      return {
        kind: "broken",
        reason: `dev login refused the persona ${persona} (${response.status()})`,
      };
    }
    await dismissCookieBanner(page);
    return undefined;
  }
  const workingAs = previewWorkingAs(persona);
  if (!workingAs) {
    return {
      kind: "unavailable",
      reason: `the persona ${persona} needs dev login (NEXT_PUBLIC_DEV_LOGIN=true): a preview user cannot be it`,
    };
  }
  const response = await page.goto("/auth/preview-login?returnTo=%2F");
  if (response?.status() === 404) {
    return {
      kind: "broken",
      reason:
        "no sign-in here: set NEXT_PUBLIC_DEV_LOGIN=true for a local server with seeded personas, or run against a preview",
    };
  }
  await dismissCookieBanner(page);
  // The chooser must be on screen before it is answered: scanning the picker
  // (or navigating away mid-choice) would record the wrong page.
  const chooser = page.getByRole("heading", {
    name: /^(Choose where and as what you are working|Where are you working today\?)$/,
  });
  try {
    await chooser.waitFor({ state: "visible", timeout: CHOOSER_TIMEOUT });
  } catch {
    return {
      kind: "broken",
      reason:
        "the preview sign-in never showed the working-as chooser: the preview user could not be signed in as a persona here",
    };
  }
  // Clicks the persona's button and waits for the chooser to go.
  await chooseWorkingAs(page, workingAs);
  return undefined;
}

/** Goes to a route and waits for what is loading to finish. */
export async function visit(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(
    () => !document.querySelector('[aria-busy="true"]'),
    undefined,
    { timeout: 15_000 }
  );
  // Let the first paint settle: before the access context arrives the old header shows for a
  // moment, and a redirect can destroy the page under a scan. A page that never goes quiet is
  // measured anyway.
  await page
    .waitForLoadState("networkidle", { timeout: 5_000 })
    .catch(() => {});
}

/**
 * Answers the request a seed stands for (tests/a11y/seeds.ts) with the seed's data, so the page is
 * scanned with it. Call before `visit`. Nothing else is touched.
 */
export async function seedPage(page: Page, seed: A11ySeed): Promise<void> {
  const answer = seedAnswer(seed);
  const { patch } = answer;
  await page.route(answer.path, async (route) => {
    if (route.request().method() !== answer.method) return route.fallback();
    if (!patch) return route.fulfill({ json: answer.body });
    const response = await route.fetch();
    return route.fulfill({ response, json: patch(await response.json()) });
  });
}

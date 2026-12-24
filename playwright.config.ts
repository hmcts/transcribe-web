import { defineConfig, devices } from "@playwright/test";
import { JUDGE_STATE } from "./tests/e2e/support/preview-user";

// The pipeline's smoke and functional stages set TEST_URL to the deployment under test.
const BASE_URL =
  process.env.PLAYWRIGHT_BASE_URL ??
  process.env.TEST_URL ??
  "http://localhost:3000";

// yarn test:smoke and test:functional name the folder the pipeline keeps:
// smoke-output/ or functional-output/, where it reads JUnit from *result.xml.
const OUTPUT = process.env.E2E_OUTPUT;
const ON_CI = Boolean(process.env.CI ?? process.env.JENKINS_URL);

// The accessibility project (DIAAT-566a): axe, and keyboard and layout basics,
// over the routes in tests/a11y/routes.ts. It signs in itself
// (tests/e2e/a11y/support.ts). It is only in the config when yarn test:a11y:scan asks
// for it (A11Y_PROJECT=1), so a plain `playwright test` (yarn test:functional,
// on every preview) runs what it ran before.
const A11Y_PROJECT = process.env.A11Y_PROJECT === "1";

export default defineConfig({
  testDir: "./tests",
  outputDir: OUTPUT ? `${OUTPUT}/test-results` : "test-results",
  fullyParallel: true,
  forbidOnly: ON_CI,
  retries: ON_CI ? 1 : 0,
  workers: ON_CI ? 1 : undefined,
  // A preview answers more slowly than a local server.
  expect: { timeout: 10_000 },
  reporter: OUTPUT
    ? [
        ["list"],
        ["junit", { outputFile: `${OUTPUT}/playwright-result.xml` }],
        ["html", { open: "never", outputFolder: `${OUTPUT}/report` }],
      ]
    : [
        ["html", { open: "never" }],
        // Machine-readable report consumed by scripts/e2e-summary.mjs to build the
        // GitHub Actions job summary (DIAAT-241). Lands inside playwright-report/
        // so it's also captured by the report artifact upload.
        ["json", { outputFile: "playwright-report/results.json" }],
      ],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    ...(A11Y_PROJECT
      ? [
          {
            name: "a11y",
            testMatch: "e2e/a11y/**/*.spec.ts",
            use: {
              ...devices["Desktop Chrome"],
              channel: process.env.PW_CHANNEL,
            },
          },
        ]
      : []),
    {
      name: "smoke",
      testMatch: "e2e/smoke.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "preview user",
      testMatch: "e2e/setup/preview-user.setup.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "recordings",
      testMatch: "e2e/setup/recordings.setup.ts",
      dependencies: ["preview user"],
      use: { storageState: JUDGE_STATE },
    },
    {
      name: "journeys",
      testMatch: ["e2e/**/*.spec.ts", "recording/e2e/**/*.spec.ts"],
      // e2e/a11y has its own project: it signs in itself and needs no storage state.
      testIgnore: ["e2e/smoke.spec.ts", "e2e/a11y/**"],
      dependencies: ["recordings"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: JUDGE_STATE,
        // A synthetic microphone. Granting the permission alone does not create
        // a capture device, so on a runner without audio hardware getUserMedia
        // would fail before the record page reached the Speech service.
        permissions: ["microphone"],
        launchOptions: {
          args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
          ],
        },
      },
    },
  ],
});

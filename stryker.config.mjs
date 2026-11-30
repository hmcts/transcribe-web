// @ts-check
/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
const config = {
  testRunner: "vitest",
  plugins: [
    "@stryker-mutator/vitest-runner",
    "./scripts/stryker-style-ignorer.mjs",
  ],
  mutate: [
    "app/**/*.{ts,tsx}",
    "components/**/*.{ts,tsx}",
    "hooks/**/*.{ts,tsx}",
    "lib/**/*.{ts,tsx}",
    "providers/**/*.{ts,tsx}",
  ],
  coverageAnalysis: "perTest",
  ignoreStatic: true,
  ignorers: ["style-only"],
  // DIAAT-409: today's floor, raised as tests are added, up to break: 70.
  thresholds: { high: 80, low: 70, break: 55 },
  reporters: ["clear-text", "progress", "html", "json"],
  // The nightly pipeline's mutation stage archives functional-output/.
  htmlReporter: { fileName: "functional-output/mutation/index.html" },
  jsonReporter: { fileName: "functional-output/mutation/mutation.json" },
  tempDirName: ".stryker-tmp",
};

export default config;

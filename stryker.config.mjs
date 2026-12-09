// @ts-check
import { MUTATION_SHARDS, MUTATION_SOURCES } from "./scripts/mutation-shards.mjs";

// The nightly workflow runs one share per job (MUTATION_SHARD), and its score job
// applies the floor to them all together, so a run here has no break threshold.
const shard = process.env.MUTATION_SHARD;
if (shard && !(shard in MUTATION_SHARDS)) {
  throw new Error(`MUTATION_SHARD must be one of: ${Object.keys(MUTATION_SHARDS).join(", ")}`);
}
const name = shard ?? "all";

/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
const config = {
  testRunner: "vitest",
  plugins: [
    "@stryker-mutator/vitest-runner",
    "./scripts/stryker-style-ignorer.mjs",
  ],
  mutate: shard ? MUTATION_SHARDS[shard] : MUTATION_SOURCES,
  coverageAnalysis: "perTest",
  // A share's first test pass runs every test that imports its files. For the lib
  // shares that is most of the suite, which can run past Stryker's default 5 minutes.
  dryRunTimeoutMinutes: 20,
  ignoreStatic: true,
  ignorers: ["style-only"],
  thresholds: { high: 80, low: 70, break: null },
  reporters: ["clear-text", "progress", "html", "json"],
  htmlReporter: { fileName: `reports/mutation/${name}.html` },
  jsonReporter: { fileName: `reports/mutation/${name}.json` },
  tempDirName: ".stryker-tmp",
};

export default config;

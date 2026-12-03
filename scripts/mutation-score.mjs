import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { MUTATION_SHARDS, shardsByFile } from "./mutation-shards.mjs";

const CAUGHT = new Set(["Killed", "Timeout"]);

function tally(report) {
  const counts = { caught: 0, survived: 0, noCoverage: 0 };
  for (const file of Object.values(report.files)) {
    for (const { status } of file.mutants) {
      if (CAUGHT.has(status)) counts.caught += 1;
      else if (status === "Survived") counts.survived += 1;
      else if (status === "NoCoverage") counts.noCoverage += 1;
    }
  }
  return counts;
}

const percent = ({ caught, survived, noCoverage }) => {
  const tested = caught + survived + noCoverage;
  return tested ? (100 * caught) / tested : 0;
};

const { values } = parseArgs({
  options: {
    floor: { type: "string" },
    reports: { type: "string" },
    out: { type: "string" },
  },
});
const floor = Number(values.floor);
if (!Number.isFinite(floor) || !values.reports) {
  console.error(
    "usage: node scripts/mutation-score.mjs --floor <percent> --reports <folder> [--out <mutation-score.json>]"
  );
  process.exit(2);
}

const problems = [];
for (const [file, shards] of shardsByFile()) {
  if (shards.length !== 1) {
    problems.push(`${file} is in ${shards.length} mutation shards (scripts/mutation-shards.mjs)`);
  }
}

const rows = ["| Job | Mutants | Caught | Survived | No coverage | Score |", "|---|---|---|---|---|---|"];
const total = { caught: 0, survived: 0, noCoverage: 0 };
let missing = 0;
for (const shard of Object.keys(MUTATION_SHARDS)) {
  const path = join(values.reports, `${shard}.json`);
  if (!existsSync(path)) {
    problems.push(`no report from the ${shard} job`);
    missing += 1;
    continue;
  }
  const counts = tally(JSON.parse(readFileSync(path, "utf8")));
  for (const key of Object.keys(total)) total[key] += counts[key];
  const mutants = counts.caught + counts.survived + counts.noCoverage;
  rows.push(`| ${shard} | ${mutants} | ${counts.caught} | ${counts.survived} | ${counts.noCoverage} | ${percent(counts).toFixed(1)}% |`);
}
const score = percent(total);
const mutants = total.caught + total.survived + total.noCoverage;
rows.push(`| **All** | ${mutants} | ${total.caught} | ${total.survived} | ${total.noCoverage} | **${score.toFixed(2)}%** |`);
if (score < floor) problems.push(`the score, ${score.toFixed(2)}%, is below the floor of ${floor}%`);

const summary = [...rows, "", `The floor is ${floor}%.`, ...problems.map((problem) => `- ${problem}`)].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
// For the badge (scripts/coverage-badges.mjs): only a score from every job's report.
if (values.out && !missing) {
  writeFileSync(values.out, `${JSON.stringify({ score, mutants, ...total }, null, 2)}\n`);
}
process.exit(problems.length ? 1 : 0);

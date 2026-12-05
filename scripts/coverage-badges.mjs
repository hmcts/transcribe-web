import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// The README's badges. Whole percentages, rounded down, so "90%" always means the
// target is met: green at or above it, amber below.
export const BADGES = {
  "unit-coverage": {
    label: "unit coverage",
    target: 90,
    // Vitest's json-summary report (coverage/unit/coverage-summary.json): lines.
    percent: ({ total }) => {
      if (!total?.lines?.total) {
        throw new Error("The coverage report measured no lines");
      }
      return (100 * total.lines.covered) / total.lines.total;
    },
  },
  "mutation-score": {
    label: "mutation score",
    target: 70,
    // scripts/mutation-score.mjs --out.
    percent: ({ score }) => score,
  },
};

export const GREEN = "#00703c";
export const AMBER = "#b45309";
const LABEL_GREY = "#505a5f";

export function readReport(path) {
  if (!existsSync(path)) throw new Error(`No report at ${path}`);
  return JSON.parse(readFileSync(path, "utf8"));
}

export function badge(kind, report) {
  const { label, target, percent } = BADGES[kind];
  const figure = percent(report);
  if (!Number.isFinite(figure)) {
    throw new Error(`The report gives no ${label}`);
  }
  const value = Math.floor(figure);
  const colour = value >= target ? GREEN : AMBER;
  return { label, value, target, colour, svg: svg(label, `${value}%`, colour) };
}

// Verdana's advance widths at 11px. textLength then fits the text to its box in
// whichever font the viewer has.
// biome-ignore format: a table
const WIDTHS = {
  " ": 3.9, "%": 11.7, a: 6.6, b: 6.9, c: 5.7, d: 6.9, e: 6.6, f: 3.9, g: 6.9,
  h: 7, i: 3, j: 3.8, k: 6.5, l: 3, m: 10.7, n: 7, o: 6.7, p: 6.9, q: 6.9,
  r: 4.7, s: 5.7, t: 4.3, u: 7, v: 6.5, w: 9, x: 6.5, y: 6.5, z: 5.8,
};
const textWidth = (text) =>
  [...text].reduce((width, character) => width + (WIDTHS[character] ?? 7), 0);
const boxWidth = (text) => Math.round(textWidth(text)) + 10;

function svg(label, value, colour) {
  const labelWidth = boxWidth(label);
  const valueWidth = boxWidth(value);
  const width = labelWidth + valueWidth;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <clipPath id="round"><rect width="${width}" height="20" rx="3"/></clipPath>
  <g clip-path="url(#round)">
    <rect width="${labelWidth}" height="20" fill="${LABEL_GREY}"/>
    <rect x="${labelWidth}" width="${valueWidth}" height="20" fill="${colour}"/>
  </g>
  <g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">
    <text x="${labelWidth / 2}" y="14" textLength="${labelWidth - 10}">${label}</text>
    <text x="${labelWidth + valueWidth / 2}" y="14" textLength="${valueWidth - 10}">${value}</text>
  </g>
</svg>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {
    positionals: [kind, report, out],
  } = parseArgs({ allowPositionals: true });
  if (!(kind in BADGES) || !report || !out) {
    console.error(
      `usage: node scripts/coverage-badges.mjs ${Object.keys(BADGES).join("|")} <report.json> <badge.svg>`
    );
    process.exit(2);
  }
  try {
    const drawn = badge(kind, readReport(report));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, drawn.svg);
    const line = `${drawn.label}: ${drawn.value}% (target ${drawn.target}%)`;
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

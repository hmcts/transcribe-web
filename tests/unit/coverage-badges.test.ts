import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AMBER,
  badge,
  GREEN,
  readReport,
} from "../../scripts/coverage-badges.mjs";

const coverage = (covered: number, total: number) => ({
  total: { lines: { covered, total, pct: (100 * covered) / total } },
});

describe("the README's badges (scripts/coverage-badges.mjs)", () => {
  it("rounds unit coverage down to a whole percentage", () => {
    expect(badge("unit-coverage", coverage(8999, 10_000)).value).toBe(89);
  });

  it("colours unit coverage green from 90%, amber below", () => {
    expect(badge("unit-coverage", coverage(8999, 10_000)).colour).toBe(AMBER);
    expect(badge("unit-coverage", coverage(9000, 10_000)).colour).toBe(GREEN);
    expect(badge("unit-coverage", coverage(9001, 10_000)).colour).toBe(GREEN);
  });

  it("rounds the mutation score down and colours it green from 70%, amber below", () => {
    expect(badge("mutation-score", { score: 69.99 })).toMatchObject({
      value: 69,
      colour: AMBER,
    });
    expect(badge("mutation-score", { score: 70 })).toMatchObject({
      value: 70,
      colour: GREEN,
    });
    expect(badge("mutation-score", { score: 70.01 })).toMatchObject({
      value: 70,
      colour: GREEN,
    });
  });

  it("draws the label and the figure, and names them for screen readers", () => {
    const { svg } = badge("unit-coverage", coverage(8545, 10_000));

    expect(svg).toContain(">unit coverage</text>");
    expect(svg).toContain(">85%</text>");
    expect(svg).toContain('aria-label="unit coverage: 85%"');
    expect(svg).toContain(`fill="${AMBER}"`);
  });

  it("refuses a missing report, rather than drawing a figure", () => {
    const folder = mkdtempSync(join(tmpdir(), "badges-"));

    expect(() => readReport(join(folder, "coverage-summary.json"))).toThrow(
      /No report at/
    );
  });

  it("refuses a report without the figure", () => {
    const folder = mkdtempSync(join(tmpdir(), "badges-"));
    const path = join(folder, "mutation-score.json");
    writeFileSync(path, "{}");

    expect(() => badge("mutation-score", readReport(path))).toThrow(
      /no mutation score/
    );
    expect(() =>
      badge("unit-coverage", { total: { lines: { covered: 0, total: 0 } } })
    ).toThrow(/measured no lines/);
  });
});

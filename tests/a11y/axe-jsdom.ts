// axe-core in a jsdom unit test (DIAAT-566b, workspace-25, AC-X1).
//
// The page-wide scan in a real browser is tests/e2e/a11y/axe.spec.ts (the coordinator runs it with
// `yarn test:a11y:scan`). This is the same engine, with the same tags (AXE_TAGS), run on a rendered
// component tree in jsdom, so a violation is found by the unit's own tests and not only at the gate.
//
// What jsdom cannot do, and so what this does not claim:
//  - colour contrast (no layout, no computed colours): axe's `color-contrast` rules are switched
//    off here; the tokens are checked by tests/a11y/contrast.test.ts and the browser scan covers
//    the rendered page;
//  - `scrollable-region-focusable` and the rules that need real geometry (target size is done by
//    hand in the Playwright basics spec, not here).
// Rules that need a whole page (`region`, `landmark-*`, `page-has-heading-one`) are left on: the
// tests wrap the workspace in the `<main>` the root layout gives it.
import axe from "axe-core";
import { AXE_TAGS } from "./scan-rules";

/** Rules switched off in jsdom, with the reason. Nothing else is. */
export const JSDOM_DISABLED_RULES: Readonly<Record<string, string>> = {
  "color-contrast":
    "jsdom computes no colours: tokens are tested by contrast.test.ts",
  "color-contrast-enhanced": "AAA, and no colours in jsdom",
  "link-in-text-block": "needs computed colours",
  "scrollable-region-focusable": "needs real scroll geometry",
  "target-size":
    "needs real geometry: measured by tests/e2e/a11y/basics.spec.ts",
};

export interface JsdomViolation {
  id: string;
  impact: string | null | undefined;
  help: string;
  nodes: string[];
}

/**
 * Runs axe on `root` with the wcag2a to wcag22aa tags. Resolves to the violations (an empty list
 * is a pass). `incomplete` results (axe could not decide) are not violations and are not returned.
 */
export async function scanWithAxe(
  root: Element = document.body
): Promise<JsdomViolation[]> {
  const rules: Record<string, { enabled: boolean }> = {};
  for (const id of Object.keys(JSDOM_DISABLED_RULES)) {
    rules[id] = { enabled: false };
  }
  const results = await axe.run(root, {
    runOnly: { type: "tag", values: [...AXE_TAGS] },
    rules,
    // Not a browser: skip the work that needs one (iframes, shadow-less pages).
    resultTypes: ["violations"],
  });
  return results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map(
      (node) => `${node.target.join(" ")}  ${node.html.slice(0, 140)}`
    ),
  }));
}

/** A one-line-per-finding text for an assertion message. */
export function describeViolations(violations: JsdomViolation[]): string {
  if (violations.length === 0) return "no violations";
  return violations
    .map(
      (v) =>
        `${v.id} (${v.impact ?? "?"}): ${v.help}\n    ${v.nodes.join("\n    ")}`
    )
    .join("\n");
}

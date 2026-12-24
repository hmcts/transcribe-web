// The pure part of the axe scan (tests/e2e/a11y/axe.spec.ts), kept out of the
// spec so it is tested without a browser and without axe.
import type { A11yException } from "./exceptions";
import type { A11yPersona } from "./routes";

/** The tags the build fails on (AC-X1). */
export const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

/** The part of an axe result this harness reads. */
export interface AxeViolation {
  id: string;
  impact?: string | null;
  help?: string;
  helpUrl?: string;
  nodes: { target: unknown[]; html?: string }[];
}

export type Scheme = "light" | "dark";

export const SCHEMES: readonly Scheme[] = ["light", "dark"];
// 800 wide is the middle of the 761 to 960 px range, where the layouts change (the
// workspace and the shell switch at 761) and which 1280 and 320 never reach.
export const SIZES = [
  { width: 1280, height: 800 },
  { width: 800, height: 600 },
  { width: 320, height: 640 },
] as const;

/** The key a count is kept under in legacy-baseline.json. */
export function baselineKey(
  route: string,
  scheme: Scheme,
  width: number
): string {
  return `${route}|${scheme}|${width}`;
}

function targetText(target: unknown[]): string {
  return target
    .map((part) => (Array.isArray(part) ? part.join(" ") : String(part)))
    .join(" ");
}

/**
 * The violations left once the recorded exceptions are taken out: an exception
 * removes the nodes of its rule, on its route, whose selector it names. A
 * violation with no node left goes.
 */
export function applyExceptions(
  violations: readonly AxeViolation[],
  route: string,
  exceptions: readonly A11yException[]
): AxeViolation[] {
  const mine = exceptions.filter((each) => each.route === route);
  return violations
    .map((violation) => {
      const rules = mine.filter((each) => each.rule === violation.id);
      if (rules.length === 0) return violation;
      const nodes = violation.nodes.filter(
        (node) =>
          !rules.some(
            (each) =>
              node.target.some((part) => String(part) === each.selector) ||
              targetText(node.target) === each.selector
          )
      );
      return { ...violation, nodes };
    })
    .filter((violation) => violation.nodes.length > 0);
}

/** Elements with a finding, which is what the ratchet counts (a second element
 * failing the same rule is a regression a rule count would hide). */
export function violationCount(violations: readonly AxeViolation[]): number {
  return violations.reduce((total, each) => total + each.nodes.length, 0);
}

/** A readable list for the failure message. */
export function describeViolations(
  violations: readonly AxeViolation[]
): string {
  return violations
    .map((violation) => {
      const where = violation.nodes
        .slice(0, 5)
        .map((node) => `    ${targetText(node.target)}`)
        .join("\n");
      const more =
        violation.nodes.length > 5
          ? `\n    (and ${violation.nodes.length - 5} more)`
          : "";
      return `${violation.id} (${violation.impact ?? "no impact given"}): ${violation.help ?? ""}\n${where}${more}\n    ${violation.helpUrl ?? ""}`;
    })
    .join("\n");
}

export type Baseline = Record<string, number>;

export interface RatchetResult {
  ok: boolean;
  message: string;
}

/**
 * A ratchet route passes while its count is no higher than the recorded one.
 * No recorded count is a failure unless there is nothing to count: the baseline
 * is written once, by a person, with A11Y_UPDATE_BASELINE=1 (so an empty
 * baseline cannot quietly let every legacy finding through).
 */
export function compareToBaseline(
  key: string,
  count: number,
  baseline: Baseline
): RatchetResult {
  const recorded = baseline[key];
  if (recorded === undefined) {
    return count === 0
      ? { ok: true, message: "" }
      : {
          ok: false,
          message: `${key}: ${count} finding(s) and no baseline recorded. Record it with A11Y_UPDATE_BASELINE=1 (tests/a11y/legacy-baseline.json).`,
        };
  }
  return count <= recorded
    ? { ok: true, message: "" }
    : {
        ok: false,
        message: `${key}: ${count} finding(s), up from ${recorded} in tests/a11y/legacy-baseline.json. A legacy page may not get worse.`,
      };
}

/** The persona to the working-as button of the preview user, who holds every
 * role. undefined: that persona cannot be made on a preview. */
const PREVIEW_WORKING_AS: Partial<Record<A11yPersona, string>> = {
  "judge-iac": "Immigration and Asylum Chamber as judge",
  "jadmin-iac": "Immigration and Asylum Chamber as jurisdiction administrator",
  "legal-iac": "Immigration and Asylum Chamber as legal text manager",
  jsuper: "All jurisdictions as jurisdiction super administrator",
  sysadmin: "All jurisdictions as system administrator",
};

export function previewWorkingAs(persona: A11yPersona): string | undefined {
  return PREVIEW_WORKING_AS[persona];
}

/**
 * True when `error` says the module `name` itself cannot be found, not one it
 * needs (axe-core under @axe-core/playwright). Only the first line is read:
 * Node's "Require stack" below it names the importer's path.
 */
export function isMissingModule(error: unknown, name: string): boolean {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message !== "string") return false;
  const first = message.split("\n")[0] ?? "";
  return (
    first.includes(`Cannot find module '${name}'`) ||
    first.includes(`Cannot find package '${name}'`)
  );
}

/**
 * Why a persona could not be signed in. "unavailable" is by design (a preview
 * user cannot be a user with no role): a skip is right. "broken" is a sign-in
 * that should have worked and did not (dev login refused, no preview login, the
 * chooser never shown).
 */
export type SignInProblem =
  | { kind: "unavailable"; reason: string }
  | { kind: "broken"; reason: string };

/**
 * The skip reason for a problem, or a thrown error when the gate is required
 * (A11Y_REQUIRE_AXE=1) and the sign-in is broken: a skip does not fail a
 * Playwright run, so a broken sign-in would otherwise turn every test into a
 * skip and the stage would pass having checked nothing.
 */
export function signInSkipReason(
  problem: SignInProblem,
  required: boolean
): string {
  if (problem.kind === "broken" && required) {
    throw new Error(
      `A11Y_REQUIRE_AXE=1 and sign-in is broken, so nothing was checked: ${problem.reason}`
    );
  }
  return problem.reason;
}

/**
 * For an entry that `stays` (tests/a11y/routes.ts): "" when the visit ended on the address the
 * entry names, else the problem. A page behind a flag redirects when the flag is off, and the scan
 * would then pass on the page it was sent to.
 */
export function strayedFrom(url: string, expected: string): string {
  const at = new URL(url, "http://scan.invalid");
  return at.pathname === expected
    ? ""
    : `the visit to ${expected} ended on ${at.pathname}: a flag the page needs is off on this server, so the scan would have checked the wrong page`;
}

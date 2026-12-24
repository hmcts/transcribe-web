// Accessibility exceptions (D16: no exception merges without a recorded one).
//
// An exception removes one axe finding from one route, so the scan can stay
// strict everywhere else. Each one names the WCAG criterion, the element, an
// owner and a review date. They are reviewed at every phase gate; the owner is
// the accessibility lead (to be named: see decisions/shell-1-a11y-harness.md).
// tests/a11y/exceptions.test.ts fails on an incomplete entry, an owner of "TBC",
// a review date that has passed, or a route that is not in PAGE_ROUTES.

export interface A11yException {
  /** The axe rule id, for example "color-contrast". */
  rule: string;
  /** The WCAG success criterion, for example "1.4.3". */
  criterion: string;
  /** A PAGE_ROUTES entry. */
  route: string;
  /** The CSS selector axe reports for the element (a node's `target`). */
  selector: string;
  /** A named person or role, never empty or "TBC". */
  owner: string;
  /** YYYY-MM-DD: when the exception must be looked at again. */
  reviewBy: string;
  /** Why it is acceptable for now, and what removes it. */
  reason: string;
}

export const A11Y_EXCEPTIONS: readonly A11yException[] = [];

const FIELDS = [
  "rule",
  "criterion",
  "route",
  "selector",
  "owner",
  "reviewBy",
  "reason",
] as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CRITERION = /^\d\.\d{1,2}\.\d{1,2}$/;

/** What is wrong with the exceptions, one line each (empty: all well). */
export function exceptionProblems(
  list: readonly Partial<Record<(typeof FIELDS)[number], unknown>>[],
  today: Date = new Date(),
  routes?: readonly string[]
): string[] {
  const problems: string[] = [];
  const todayIso = today.toISOString().slice(0, 10);
  list.forEach((entry, at) => {
    const name = `exception ${at + 1} (${String(entry.rule ?? "?")} on ${String(entry.route ?? "?")})`;
    for (const field of FIELDS) {
      const value = entry[field];
      if (typeof value !== "string" || value.trim() === "") {
        problems.push(`${name}: "${field}" is missing or empty`);
      }
    }
    if (
      routes &&
      typeof entry.route === "string" &&
      entry.route.trim() !== "" &&
      !routes.includes(entry.route)
    ) {
      problems.push(
        `${name}: the route "${entry.route}" is not in PAGE_ROUTES (lib/page-routes.ts), so it would never match`
      );
    }
    const owner = typeof entry.owner === "string" ? entry.owner.trim() : "";
    if (owner !== "" && owner.toUpperCase() === "TBC") {
      problems.push(`${name}: the owner is "TBC": name one`);
    }
    if (typeof entry.criterion === "string" && entry.criterion.trim() !== "") {
      if (!CRITERION.test(entry.criterion.trim())) {
        problems.push(
          `${name}: the criterion "${entry.criterion}" is not a WCAG number like 1.4.3`
        );
      }
    }
    if (typeof entry.reviewBy === "string" && entry.reviewBy.trim() !== "") {
      if (
        !DATE.test(entry.reviewBy) ||
        Number.isNaN(Date.parse(entry.reviewBy))
      ) {
        problems.push(
          `${name}: reviewBy "${entry.reviewBy}" is not YYYY-MM-DD`
        );
      } else if (entry.reviewBy < todayIso) {
        problems.push(
          `${name}: the review date ${entry.reviewBy} has passed: review it, then move the date or remove the exception`
        );
      }
    }
  });
  return problems;
}

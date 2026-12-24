import type { SummaryItem } from "@/lib/hearings/summary-api";

// Seeds for the accessibility scan (tests/a11y/routes.ts `seed`): data a page is shown with, so a
// state that no seeded persona has by itself is scanned loaded and not empty. The scan serves a
// seed by answering the page's own request (tests/e2e/a11y/support.ts `seedPage`), so it changes
// nothing in the API: a seed with a `body` needs nothing from it, one with a `patch` reads one answer.

export type A11ySeed = "decision-draft" | "ask-on";

/**
 * What a seed answers a request with: `body` as it stands, or `patch`, which is given the answer
 * the server really gave (the page's own request is let through) and returns the one the page
 * gets. A patch keeps the rest of the server's answer, so a seed that only switches flags on
 * leaves the other flags as the server under test has them.
 */
export interface A11ySeedAnswer {
  method: string;
  path: RegExp;
  body?: unknown;
  patch?: (real: unknown) => unknown;
}

/** The runtime flags a seed switches on, over the answer of GET /api/flags. */
export function withFlagsOn(real: unknown, names: readonly string[]): unknown {
  const flags =
    real && typeof real === "object" && !Array.isArray(real) ? real : {};
  return { ...flags, ...Object.fromEntries(names.map((name) => [name, true])) };
}

const ANSWERS: Record<A11ySeed, A11ySeedAnswer> = {
  // The hearing workspace with the two flags the mock API does not serve on (the scan server's
  // Decision tab is on through decision_tab): hearing_records, which gives a hearing with a real
  // id its stored decision, and hearing_assistant, which draws Ask about this hearing (the
  // docked column from 1300 px, the bar below it). Same answer as the Ask panel's browser check
  // gives the page. Not covered by this seed: a stored hearing's Decision tab (the mock has no
  // hearing records), the loaded document, and the Ask panel open (it opens from the bar at the
  // scan's sizes): jsdom scans the Decision tab (tests/unit/decision/*.test.tsx) and the panel
  // (tests/unit/ask/ask-panel-ui.test.tsx), and a browser check measured the sheet.
  "ask-on": {
    method: "GET",
    path: /\/api\/flags(\?|$)/,
    patch: (real) =>
      withFlagsOn(real, ["hearing_records", "hearing_assistant"]),
  },
  // Today's "Pick up where you left off" card with a decision in draft (the sentence
  // "{reference} - decision draft, {n} things to finish - saved {when}" on the tinted card), the
  // "Check the transcript" card with a transcript whose passage count is not known yet
  // ("Checking passages"), and a hearing with no case reference (distinct accessible names).
  // The server under test has redesign_hearings, hearing_workspace and decision_tab on.
  "decision-draft": {
    method: "GET",
    path: /\/hearing-summary(\?|$)/,
    body: summaryPage([
      seedHearing("a11y-seed-draft", {
        case_reference: "PA/00001/2026",
        decision: { state: "draft", missing: 3, source: "decision" },
        status: "drafting",
        last_activity_at: new Date().toISOString(),
      }),
      seedHearing("a11y-seed-checking", {
        case_reference: "PA/00002/2026",
        hearing_date: "2026-12-08",
      }),
      seedHearing("a11y-seed-unreferenced", {
        case_reference: null,
        hearing_date: "2026-12-07",
      }),
    ]),
  },
};

function seedHearing(id: string, over: Partial<SummaryItem>): SummaryItem {
  return {
    id,
    kind: "hearing",
    case_reference: null,
    created_at: "2026-12-01T09:00:00Z",
    updated_at: "2026-12-10T10:00:00Z",
    last_activity_at: "2026-12-10T10:00:00Z",
    hearing_date: "2026-12-09",
    template: null,
    recording: {
      state: "ready",
      days: 1,
      days_complete: 1,
      days_failed: 0,
      days_processing: 0,
      progress_percent: null,
      duration_seconds: 3600,
      // null: the count is not worked out yet.
      passages_to_check: null,
    },
    notes: null,
    decision: { state: "none", missing: null, source: null },
    status: "draft",
    ...over,
  };
}

function summaryPage(items: SummaryItem[]) {
  return { items, total: items.length, limit: 100, offset: 0 };
}

export function seedAnswer(seed: A11ySeed) {
  return ANSWERS[seed];
}

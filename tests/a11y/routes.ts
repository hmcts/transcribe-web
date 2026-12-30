// The accessibility route list (DIAAT-566a, S-0.3, AC-X1).
//
// Every entry of lib/page-routes.ts is either scanned (A11Y_ROUTES) or left out
// on purpose with a reason (A11Y_SKIPPED). tests/a11y/route-coverage.test.ts
// holds the two lists to PAGE_ROUTES, so adding a page fails CI until it is
// listed here. tests/e2e/a11y/axe.spec.ts and basics.spec.ts visit the list.

import type { A11ySeed } from "./seeds";

/** A dev persona (lib/dev-personas.ts) or the browser with no session. */
export type A11yPersona =
  | "judge-et"
  | "judge-iac"
  | "multi"
  | "jadmin-iac"
  | "jadmin-et"
  | "legal-iac"
  | "many"
  | "jsuper"
  | "sysadmin"
  | "no-role"
  | "signed-out";

/**
 * strict: axe must find nothing (the new shell, the picker and the system
 * states are born checked).
 * ratchet: a live page not yet redesigned: the count of violations may not go
 * up from tests/a11y/legacy-baseline.json. The unit that ships the page with
 * its flag on flips it to strict.
 */
export type A11yStatus = "strict" | "ratchet";

export interface A11yRoute {
  /** A PAGE_ROUTES entry. */
  route: string;
  persona: A11yPersona;
  status: A11yStatus;
  /** What fills the ":id" of a route that has one. */
  sample?: string;
  /**
   * Data the page is scanned with (tests/a11y/seeds.ts), for a state no seeded persona has by
   * itself. The same route may be listed again with a seed: a route is listed once per seed.
   */
  seed?: A11ySeed;
  /**
   * The visit must end on the address the entry names. For a page behind a flag, whose flag-off
   * answer is a redirect to another page that is also scanned: with the flag off the scan would
   * pass on the wrong page, so it fails here instead.
   */
  stays?: boolean;
}

export interface A11ySkipped {
  route: string;
  reason: string;
}

/**
 * The id of the template the dev mock API seeds for the IAC administrator (Decision and reasons,
 * Live, with every kind of field: `iac-dr` in scripts/dev-mock-templates.mjs). The Templates
 * pages take it as their ":id".
 */
export const TEMPLATES_SAMPLE = "iac-dr";

// The jurisdiction chambers' ids do not matter here: a persona is a seeded
// account (tests/data/seed_local.py in transcribe-api), not a URL.
export const A11Y_ROUTES: readonly A11yRoute[] = [
  { route: "/", persona: "judge-iac", status: "ratchet" },
  { route: "/accessibility", persona: "signed-out", status: "ratchet" },
  // Your access (content-8). TODO(a11y owner): strict once the shell's header is the new one.
  { route: "/account", persona: "judge-iac", status: "ratchet" },
  { route: "/admin", persona: "jadmin-iac", status: "ratchet" },
  // The Templates pages (templates-13, templates_redesign): the administrator's. They are
  // scanned loaded, not on the "Template not found" state an id the seed lacks shows: the
  // samples are the dev mock API's seeded template (TEMPLATES_SAMPLE). Run the scan against
  // `node scripts/dev-mock-api.mjs` (templates_redesign is on there by default, so the pages are
  // not a 404); tests/unit/dev-mock-api.test.ts holds the samples to the mock's seed. With the
  // history drawer and the dialogs showing the pages are scanned in
  // tests/unit/templates-a11y-gate.test.tsx (the scan here only loads each page).
  { route: "/admin/templates", persona: "jadmin-iac", status: "ratchet" },
  { route: "/admin/templates/new", persona: "jadmin-iac", status: "ratchet" },
  {
    route: "/admin/templates/:id",
    persona: "jadmin-iac",
    status: "ratchet",
    sample: TEMPLATES_SAMPLE,
  },
  {
    route: "/admin/templates/:id/fields",
    persona: "jadmin-iac",
    status: "ratchet",
    sample: TEMPLATES_SAMPLE,
  },
  {
    route: "/admin/templates/:id/preview",
    persona: "jadmin-iac",
    status: "ratchet",
    sample: TEMPLATES_SAMPLE,
  },
  {
    route: "/admin/templates/:id/publish",
    persona: "jadmin-iac",
    status: "ratchet",
    sample: TEMPLATES_SAMPLE,
  },
  { route: "/coming-soon", persona: "judge-iac", status: "ratchet" },
  // Public pages: the signed-out layout needs a server with login on (the spec
  // skips them unless A11Y_SIGNED_OUT=1, see axe.spec.ts).
  { route: "/cookies", persona: "signed-out", status: "ratchet" },
  { route: "/decisions", persona: "judge-iac", status: "ratchet" },
  // The Hearings list (hearings-5) is born checked, behind redesign_hearings: turn the flag on to run it.
  // The hearing workspace (workspace-25-a11y-gate, DIAAT-566b), behind hearing_workspace (and
  // dictation_enabled for Notes and Details): turn the flags on to run these. Born checked: axe
  // must find nothing. Unit-test cover of the loaded pages, with a menu, a dialog, a drawer and an
  // alert showing, is tests/unit/workspace/a11y-gate-*.test.tsx.
  // `current` is the live dictation, so Notes and Details load with no recording behind them.
  {
    route: "/hearing/:id/details",
    persona: "judge-iac",
    status: "strict",
    sample: "current",
  },
  // The Decision tab (decision_tab, D33; DIAAT-538 to 545), gate phase-3 B13. `current` is the live
  // dictation: no hearing record behind it, so the tab shows the state the dictation gives it (with
  // no template chosen, "no template"; the loaded document is scanned in jsdom, tests/unit/decision/).
  // `stays`: with decision_tab off the tab redirects to Notes, which is scanned too, and the scan
  // would pass on the wrong page; run it against a server with decision_tab on (the mock API:
  // MOCK_DECISION_TAB=true). A hearing with a stored decision (its document, status and Versions in
  // the browser) needs hearing records the mock API does not have: TODO(a11y owner), listed in
  // decisions/gate-b13-a11y-decision-ask.md for the enablement checklist (decision-21).
  {
    route: "/hearing/:id/decision",
    persona: "judge-iac",
    status: "strict",
    sample: "current",
    stays: true,
  },
  // The same page with hearing_records and hearing_assistant on (the "ask-on" seed): Ask about this
  // hearing drawn on it (the bar at the scan's 1280 and 320 px; the panel docks from 1300 px and
  // opens as a sheet from the bar, which a browser check measured at 320x256).
  {
    route: "/hearing/:id/decision",
    persona: "judge-iac",
    status: "strict",
    sample: "current",
    seed: "ask-on",
    stays: true,
  },
  {
    route: "/hearing/:id/notes",
    persona: "judge-iac",
    status: "strict",
    sample: "current",
  },
  {
    route: "/hearing/:id/transcript",
    persona: "judge-iac",
    status: "strict",
    // No such hearing: the workspace's own "not found" page, which any seed shows.
    // TODO(a11y owner): point this at a seeded hearing so the loaded Transcript tab is scanned
    // in the browser (the loaded tab is scanned in the unit tests, with real passages).
    sample: "00000000-0000-0000-0000-000000000000",
  },
  { route: "/hearings", persona: "judge-iac", status: "strict" },
  // Add a recording (hearings-11) is born checked, behind redesign_add_recording (and redesign_hearings).
  { route: "/hearings/add-recording", persona: "judge-iac", status: "strict" },
  // New hearing (hearings-14) is born checked, behind redesign_new_hearing (and redesign_hearings).
  { route: "/hearings/new", persona: "judge-iac", status: "strict" },
  { route: "/hearings/new/dictate", persona: "judge-iac", status: "strict" },
  { route: "/hearings/new/later", persona: "judge-iac", status: "strict" },
  { route: "/help", persona: "judge-iac", status: "ratchet" },
  // Manage (DIAAT-564), behind redesign_manage: turn the flag on to run these. Each page is
  // scanned as a persona that holds its section's permission (lib/manage/sections.ts), so the
  // page itself shows, not the denied notice. The Overview is born checked; the sections mount
  // the live panels, so they ratchet. TODO(a11y owner): point the :id samples at seeded records.
  { route: "/manage", persona: "jadmin-iac", status: "strict" },
  // All accounts (accounts.manage): a super administrator's.
  { route: "/manage/accounts", persona: "jsuper", status: "ratchet" },
  // Super administrators (jurisdiction_super_admin.assign): the system administrator's.
  { route: "/manage/admins", persona: "sysadmin", status: "ratchet" },
  // Feedback (feedback.read): the system administrator's.
  { route: "/manage/feedback", persona: "sysadmin", status: "ratchet" },
  // Feature flags (feature_flags.manage): the system administrator's.
  { route: "/manage/flags", persona: "sysadmin", status: "ratchet" },
  { route: "/manage/jurisdictions", persona: "jsuper", status: "ratchet" },
  { route: "/manage/jurisdictions/new", persona: "jsuper", status: "ratchet" },
  {
    route: "/manage/jurisdictions/:id",
    persona: "jsuper",
    status: "ratchet",
    // The jurisdiction's code (the seeded IAC one).
    sample: "IAC",
  },
  // Content lists (legal_text.manage): the legal text manager's, which an administrator is not.
  { route: "/manage/lists", persona: "legal-iac", status: "ratchet" },
  {
    route: "/manage/lists/:id",
    persona: "legal-iac",
    status: "ratchet",
    // No such list: the page's own "not found" state, which any seed shows.
    sample: "00000000-0000-0000-0000-000000000000",
  },
  { route: "/manage/people", persona: "jadmin-iac", status: "ratchet" },
  { route: "/manage/requests", persona: "jadmin-iac", status: "ratchet" },
  {
    route: "/manage/requests/:id",
    persona: "jadmin-iac",
    status: "ratchet",
    // No such request: the page's own "not found" state, which any seed shows.
    sample: "00000000-0000-0000-0000-000000000000",
  },
  // Templates: it mounts TemplatesRedirect. With templates_redesign off (the default, and the
  // scan's) it is the live editor, scanned as it stands; with it on it sends the person to
  // /admin/templates, which is the row above (gate phase-2-manage B5).
  { route: "/manage/templates", persona: "jadmin-iac", status: "ratchet" },
  // A bookmark of the prototype's Content lists: it lands on /manage/lists.
  { route: "/manage/wording", persona: "legal-iac", status: "ratchet" },
  {
    route: "/manage/:id",
    persona: "jadmin-iac",
    status: "ratchet",
    // An address under /manage that is no page: the notice and the Overview.
    sample: "no-such-page",
  },
  { route: "/privacy", persona: "signed-out", status: "ratchet" },
  { route: "/record", persona: "judge-iac", status: "ratchet" },
  { route: "/recording", persona: "judge-iac", status: "ratchet" },
  {
    route: "/recording/jobs/:id",
    persona: "judge-iac",
    status: "ratchet",
    // No such job: the page's own "not found" state, which any seed shows.
    // TODO(a11y owner): point this at a seeded job so the loaded page is scanned.
    sample: "00000000-0000-0000-0000-000000000000",
  },
  // Signed-out page (shell-20): a public page, born checked. Like the other public pages it
  // needs a server with login on (A11Y_SIGNED_OUT=1, see axe.spec.ts); it calls no API.
  { route: "/signed-out", persona: "signed-out", status: "strict" },
  // Today (hearings-8): behind redesign_today; a page born checked.
  { route: "/today", persona: "judge-iac", status: "strict" },
  // Today with a decision in draft (the resume card's new sentence on its tinted card), a transcript
  // whose passage count is not known yet and a hearing with no case reference (phase 2b gate B8).
  {
    route: "/today",
    persona: "judge-iac",
    status: "strict",
    seed: "decision-draft",
  },
  { route: "/upload", persona: "judge-iac", status: "ratchet" },
  // Live translation's setup state (DIAAT-577): the dev mock API has `live_translation` on.
  {
    route: "/translation",
    persona: "judge-iac",
    status: "strict",
    stays: true,
  },
  { route: "/your-details", persona: "judge-iac", status: "ratchet" },
];

// An entry here says why a page is left out, so a page is never unscanned by
// accident.
export const A11Y_SKIPPED: readonly A11ySkipped[] = [
  {
    route: "/hearing/:id",
    reason:
      "No content of its own: the workspace sends the visitor to the hearing's default tab, which is scanned (workspace-2).",
  },
  {
    route: "/hearing/:id/notes/:id",
    reason:
      "A section of Notes named in the address (SD-17): the same page and tab as /hearing/:id/notes, which is scanned. The list fills only one id.",
  },
  {
    route: "/request-access",
    reason:
      "Only redirects to /account (content-8); the form it had is scanned there.",
  },
];

/** The address a visit goes to: the route with its ":id" filled. */
export function a11yPath(entry: A11yRoute): string {
  if (!entry.route.includes(":id")) return entry.route;
  if (!entry.sample) {
    throw new Error(`${entry.route} takes an id: give the entry a "sample".`);
  }
  return entry.route.replace(":id", encodeURIComponent(entry.sample));
}

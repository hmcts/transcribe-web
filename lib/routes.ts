import {
  DECISIONS_HREF,
  DICTATION_HREF,
  HEARING_RECORDINGS_HREF,
  WORKSPACE_BASE_PATH,
} from "@/lib/navigation";

// DIAAT-553: the one table of the app's addresses (Next paths, not the
// prototype's hash routes). The header, the palette, the redirects and the
// pages read these values; none writes a path of its own.
//
// Constants and builders only. `lib/page-routes.ts` is edited by whichever unit
// adds a page, never here. The permission each area needs is in
// `lib/access/routes.ts`.
//
// BD-shell-4-2: Today is served at `/today`; `/` stays the welcome page (and
// sends a judge-capable user to `/today` when `redesign_today` is on, see
// `components/main-component.tsx`). The address is the coordinator's call and
// is still to be confirmed; moving it is the `today` line below, because the
// nav, `homeFor` and the redirect all read `ROUTES.today`.

/** The tabs of the hearing workspace. */
export type WorkspaceTab = "transcript" | "notes" | "decision" | "details";

const HOME = "/";
const TODAY = "/today";
const HEARINGS = "/hearings";
/** Every hearing workspace address is under this (`/hearing/<id>/<tab>`). */
export const WORKSPACE_BASE = WORKSPACE_BASE_PATH;
const HEARING = WORKSPACE_BASE;

/** The workspace address of a hearing, or of the user's one live draft (`/hearing/current`). */
function workspaceBase(id: string): string {
  return `${HEARING}/${encodeURIComponent(id)}`;
}

/**
 * `/hearing/<id>/<tab>` (tab defaults to the transcript), or
 * `/hearing/<id>/notes/<section>` when a notes section is named.
 */
function workspace(
  id: string,
  tab: WorkspaceTab = "transcript",
  section?: string
): string {
  const base = `${workspaceBase(id)}/${tab}`;
  return tab === "notes" && section
    ? `${base}/${encodeURIComponent(section)}`
    : base;
}

/** The user's one live dictation draft: `/hearing/current/<tab>`. Singular `hearing`, so it cannot collide with `/hearings/new`. */
function workspaceCurrent(tab: WorkspaceTab = "transcript"): string {
  return `${HEARING}/current/${tab}`;
}

/** Add a recording: a new hearing, or a further day of `hearingId` (`?hearing=<id>`). */
function addRecordingFor(hearingId?: string): string {
  return hearingId
    ? `${HEARINGS}/add-recording?hearing=${encodeURIComponent(hearingId)}`
    : `${HEARINGS}/add-recording`;
}

export const ROUTES = {
  /** The landing page. */
  home: HOME,
  /** Today, the judge's home page when `redesign_today` is on. Not `/`: that is the welcome page. */
  today: TODAY,
  hearings: HEARINGS,
  newHearing: `${HEARINGS}/new`,
  addRecording: `${HEARINGS}/add-recording`,
  /** The name the hearings spec uses; the same address. */
  newHearingRecording: `${HEARINGS}/add-recording`,
  /** New hearing with "Dictate now" preselected (Today's start card). */
  newHearingDictate: `${HEARINGS}/new/dictate`,
  /** New hearing with "Answer the questions first" preselected (Today's start card). */
  newHearingLater: `${HEARINGS}/new/later`,
  addRecordingFor,
  workspace,
  workspaceCurrent,
  yourDetails: "/your-details",
  translation: "/translation",
  yourAccess: "/account",
  help: "/help",
  cookies: "/cookies",
  privacy: "/privacy",
  accessibility: "/accessibility",
  signedOut: "/signed-out",
  manage: "/manage",
  /** Legacy: the admin area, until Manage replaces it (`redesign_manage`). */
  admin: "/admin",
  /** Legacy: the list of dictations. */
  decisions: DECISIONS_HREF,
  /** Legacy: the hearing recordings list. */
  recordings: HEARING_RECORDINGS_HREF,
  /** Legacy: start dictating (`/record?mode=mic`). */
  dictate: DICTATION_HREF,
} as const;

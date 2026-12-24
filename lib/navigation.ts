// The app has two feature areas with confusingly similar routes: /record is
// live dictation of a court decision, /recording is uploading a hearing
// recording for batch transcription. Decisions (/decisions) lists the
// dictations and starts a new one at /record. The header nav and the landing
// page both link to Decisions and Recordings under the same labels, so each
// name always leads to the same place.
//
// DIAAT-548, D18: with `redesign_hearings` on, /decisions is redirected to
// /hearings?type=dictation (the row in lib/routes/redirects.ts), and the
// header's Recordings link is hidden by the nav model. /recording is NOT
// redirected until `redesign_add_recording` is on (hearings-11): the Hearings
// page's "Add a recording" button points here until then, so a redirect would
// make it loop. /record and /recording/jobs/<id> are not redirected by the
// cutover either. The old pages stay until a person retires the flag.
export const DECISIONS_HREF = "/decisions";
export const DICTATION_BASE_PATH = "/record";
export const DICTATION_HREF = `${DICTATION_BASE_PATH}?mode=mic`;
// The dictation upload page (a recording to dictate from, rather than the microphone).
export const DICTATION_UPLOAD_PATH = "/upload";
export const HEARING_RECORDINGS_HREF = "/recording";
// DIAAT-556: the hearing workspace's one live dictation draft, `/hearing/current/<tab>`. Dictation
// is its only content, so it is turned away with dictation switched off, as `/record` is.
export const WORKSPACE_BASE_PATH = "/hearing";
export const WORKSPACE_CURRENT_PATH = `${WORKSPACE_BASE_PATH}/current`;

// Segment-aware prefix match: "/record" must not match "/recording".
export function isPathActive(pathname: string | null, base: string): boolean {
  if (!pathname) return false;
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * DIAAT-556, AC-X9: the Dictation nav item stays the current one on the workspace's dictation
 * draft (`/hearing/current/...`), as it is on `/record`.
 */
export function isDictationPathActive(pathname: string | null): boolean {
  return (
    isPathActive(pathname, DICTATION_BASE_PATH) ||
    isPathActive(pathname, WORKSPACE_CURRENT_PATH)
  );
}

/**
 * DIAAT-556, AC-X9: the Hearing recordings nav item stays the current one on a recording's
 * workspace (`/hearing/<id>/...`, any id but the reserved `current`), as it is on its old page.
 */
export function isHearingRecordingsPathActive(
  pathname: string | null
): boolean {
  return (
    isPathActive(pathname, HEARING_RECORDINGS_HREF) ||
    (isPathActive(pathname, WORKSPACE_BASE_PATH) &&
      !isPathActive(pathname, WORKSPACE_CURRENT_PATH))
  );
}

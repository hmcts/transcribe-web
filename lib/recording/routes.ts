import { ROUTES, type WorkspaceTab } from "@/lib/routes";

// Page paths in the recording area. Its pages live under app/recording/ in
// the merged app ("/" is the dictation home page), so internal links and
// router pushes must carry the /recording prefix. Not affected by
// lib/recording/base-path.ts, which only prefixes calls to the area's own
// route handlers under /api/*.
export const RECORDING_HOME = "/recording";

/**
 * A hearing's old page. Always the old address, whatever `hearing_workspace` says: it is where the
 * workspace sends a visitor while the flag is off (SD-23), so it must not depend on the flag. A
 * link that should follow the flag uses `useHearingHref()` (hooks/use-hearing-href.ts).
 */
export function jobPath(jobId: string): string {
  return `${RECORDING_HOME}/jobs/${jobId}`;
}

/**
 * A hearing's page in the workspace (DIAAT-556, SD-2): `/hearing/<id>/<tab>`, the transcript when
 * no tab is named. The id is the hearing's, never a case reference.
 */
export function hearingPath(
  hearingId: string,
  tab: WorkspaceTab = "transcript"
): string {
  return ROUTES.workspace(hearingId, tab);
}

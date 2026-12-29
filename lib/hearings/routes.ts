import {
  DECISIONS_HREF,
  DICTATION_HREF,
  HEARING_RECORDINGS_HREF,
} from "@/lib/navigation";
import { hearingPath, jobPath } from "@/lib/recording/routes";
import { ROUTES } from "@/lib/routes";
import type { HearingListItem } from "./types";

// DIAAT-548a: the addresses of the Hearings area, in one place, so a route that
// moves (the workspace spec moves `/recording/jobs/<id>` to
// `/hearings/<id>/transcript`) changes here and nowhere else.
//
// BD-hearings-3-1, BD-shell-4-3: these are aliases of `ROUTES`
// (`lib/routes.ts`, shell-4-route-map), the one table of addresses. Callers do
// not change; the values follow the confirmed route table.

export { DECISIONS_HREF, DICTATION_HREF, HEARING_RECORDINGS_HREF };

export const HEARINGS_HREF = ROUTES.hearings;
export const NEW_HEARING_HREF = ROUTES.newHearing;
/** Add a recording as a new hearing (or via smart match). */
export const NEW_HEARING_RECORDING_HREF = ROUTES.addRecording;

/** `/hearings?type=dictation` or `?type=recording`: the list with its Source select set. */
export function hearingsListHref(source?: HearingListItem["source"]): string {
  return source ? `${HEARINGS_HREF}?type=${source}` : HEARINGS_HREF;
}

/** Add a recording: a new hearing, or a further day of `hearingId`. */
export function addRecordingHref(hearingId?: string): string {
  return ROUTES.addRecordingFor(hearingId);
}

/**
 * A recording hearing's address: the workspace's Transcript tab with `hearing_workspace` on, else
 * its old page (the same choice as `hearingHrefFor` in hooks/use-hearing-href.ts, which this file
 * cannot import without pulling the flags provider into a pure module). A link drawn for the old
 * page still works with the flag on, but through a redirect hop (hooks/use-cutover-redirect.ts).
 */
export function recordingHearingHref(
  hearingId: string,
  workspaceOn = false
): string {
  return workspaceOn ? hearingPath(hearingId) : jobPath(hearingId);
}

/**
 * Where a row (or a palette result) goes. A recording hearing opens its
 * transcript page (`workspaceOn`: the workspace's, else the old one). A
 * dictation has no page of its own until the workspace area builds one: it
 * opens as a preview sheet on the list, so anywhere other than the list itself
 * (the palette) it goes to the list filtered to dictations (BD-hearings-3-2).
 */
export function hearingHref(
  item: Pick<HearingListItem, "source" | "id">,
  workspaceOn = false
): string {
  return item.source === "recording"
    ? recordingHearingHref(item.id, workspaceOn)
    : hearingsListHref("dictation");
}

// `hearingNotesHref` and the Details href belong to the workspace area
// (`lib/workspace/`); they are not defined here until it merges.

// DIAAT-552a: the two New hearing addresses Today's start cards use when
// `redesign_new_hearing` is on (hearings-14 builds the page). Aliases of
// `ROUTES`, like the rest of this file.
/** New hearing with "Dictate now" preselected. */
export const NEW_HEARING_DICTATE_HREF = ROUTES.newHearingDictate;
/** New hearing with "Answer the questions first" preselected. */
export const NEW_HEARING_LATER_HREF = ROUTES.newHearingLater;

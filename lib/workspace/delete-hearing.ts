import {
  DECISION_VERSIONS,
  DICTATIONS_KEPT,
  HEARING_DELETES_NO_AUDIO,
  ISSUED_DECISION_GOES,
  ISSUED_VERSION_GOES,
  SAVED_WORK_GOES,
} from "@/lib/hearings/delete-copy";
import {
  deleteHearingRecord,
  HearingRecordsError,
} from "@/lib/hearings/records-api";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { type CountUnit, counted } from "@/lib/recording/recording-label";

// DIAAT-556 (workspace-3): Delete hearing, from the workspace header's menu. It calls the live
// `DELETE /api/hearings/<id>`, which removes every day; a hearing entity with no day goes through
// `DELETE /api/hearing-records/<id>` (D4).

/** The route's own words when some day was kept (502), and the words for any other failure. */
export const NOT_EVERY_RECORDING_DELETED =
  "Not every recording of this hearing could be deleted. Try again.";

export class DeleteHearingFailed extends Error {}

/** The title of the confirm: it names the hearing (AC-X13). */
export function deleteTitle(reference: string): string {
  return `Delete ${reference}?`;
}

/** What the confirm says about the hearing, with `hearing_records` on (D4). */
export interface DeleteWording {
  /** `hearing_records` is on: name the notes, the decision draft and what is kept. */
  hearingRecords?: boolean;
  /** The hearing's decision is issued: say that the issued decision goes too. */
  issuedDecision?: boolean;
  /**
   * The decision is a draft again after "Make a new version" and kept its issued version (DIAAT-542):
   * say that the issued version goes too.
   */
  issuedVersion?: boolean;
}

/**
 * What the confirm says is deleted. Without `hearing_records` it is the live words of
 * `delete-job-button.tsx` (SD-24), then that any saved notes and decision go too. With it (D4) it names the
 * transcript, the notes and the decision draft with every saved version, an issued decision when
 * there is one, and says that dictations are kept. A hearing with no day has no audio to name.
 */
export function deleteDescription(
  reference: string,
  dayCount: number,
  unit: CountUnit,
  wording: DeleteWording = {}
): string {
  if (wording.hearingRecords) {
    const things =
      dayCount === 0
        ? HEARING_DELETES_NO_AUDIO
        : dayCount > 1
          ? `all ${counted(dayCount, unit)} of audio and their transcripts, the notes and decision draft`
          : "the audio file, transcript, notes and decision draft";
    const issued = wording.issuedDecision
      ? `${ISSUED_DECISION_GOES} `
      : wording.issuedVersion
        ? `${ISSUED_VERSION_GOES} `
        : "";
    return `This will permanently delete ${things} for “${reference}”, and ${DECISION_VERSIONS}. ${issued}${DICTATIONS_KEPT} This cannot be undone.`;
  }
  const what =
    dayCount > 1
      ? `all ${counted(dayCount, unit)} of audio and their transcripts for`
      : "the audio file and transcript for";
  return `This will permanently delete ${what} “${reference}”. ${SAVED_WORK_GOES} This cannot be undone.`;
}

async function routeMessage(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (
      body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string" &&
      body.error.trim()
    ) {
      return body.error;
    }
  } catch {
    // No JSON body: the fixed sentence is used.
  }
  return null;
}

/**
 * Deletes the hearing (every day) or throws `DeleteHearingFailed` with the sentence to show.
 * A 404 means it is already gone, which is what was asked for.
 */
export async function deleteRecordingHearing(hearingId: string): Promise<void> {
  let response: Response;
  try {
    response = await recordingFetch(
      apiPath(`/api/hearings/${encodeURIComponent(hearingId)}`),
      { method: "DELETE" }
    );
  } catch (error) {
    console.error("Error deleting hearing:", error);
    throw new DeleteHearingFailed(NOT_EVERY_RECORDING_DELETED);
  }
  if (response.ok || response.status === 404) return;
  throw new DeleteHearingFailed(
    (await routeMessage(response)) ?? NOT_EVERY_RECORDING_DELETED
  );
}

const FOCUS_WAIT_MS = 5000;

/**
 * After the hearing is deleted and the page has gone to the hearing list: focus its h1 (the page
 * that asked has unmounted, so this runs outside React). It waits until the address is no longer
 * `from` and the new page has an h1, and only moves focus if nothing else has taken it.
 */
export function focusListHeadingWhenArrived(from: string): void {
  if (typeof window === "undefined") return;
  const started = Date.now();
  const tick = () => {
    if (window.location.pathname !== from) {
      const heading = document.querySelector<HTMLElement>("main h1");
      if (heading) {
        const active = document.activeElement;
        if (!active || active === document.body) {
          if (!heading.hasAttribute("tabindex")) {
            heading.setAttribute("tabindex", "-1");
            heading.addEventListener(
              "blur",
              () => heading.removeAttribute("tabindex"),
              { once: true }
            );
          }
          heading.focus({ preventScroll: true });
        }
        return;
      }
    }
    if (Date.now() - started < FOCUS_WAIT_MS) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Deletes a hearing entity that has no recording day (`DELETE /api/hearing-records/{id}`) or throws
 * `DeleteHearingFailed` with the sentence to show. A 404 is a failure here: nothing was deleted.
 */
export async function deleteHearingWithNoDay(hearingId: string): Promise<void> {
  try {
    await deleteHearingRecord(hearingId);
  } catch (error) {
    console.error("Error deleting hearing record:", error);
    throw new DeleteHearingFailed(
      error instanceof HearingRecordsError
        ? error.message
        : NOT_EVERY_RECORDING_DELETED
    );
  }
}

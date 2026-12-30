import { DONE_MEETING_TAG } from "@/components/meetings-table/types";
import { track } from "@/lib/analytics";
import {
  addTagToTranscriptionStrict,
  deleteTranscriptionStrict,
  removeTagFromTranscription,
} from "@/lib/database";
import { getDecision, setDecisionStatus } from "@/lib/decision/api";
import { DecisionError } from "@/lib/decision/errors";
import {
  DECISION_VERSIONS,
  DICTATIONS_KEPT,
  HEARING_DELETES_NO_AUDIO,
  HEARING_DELETES_WITH_AUDIO,
  ISSUED_DECISION_GOES,
  ISSUED_VERSION_GOES,
  SAVED_WORK_GOES,
} from "@/lib/hearings/delete-copy";
import {
  deleteHearingRecord,
  HearingRecordsError,
} from "@/lib/hearings/records-api";
import type { HearingListItem } from "@/lib/hearings/types";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";

// DIAAT-548b: what a row of the Hearings list does, apart from how it looks.
// The row menu (components/hearings/row-actions.tsx) calls these and owns the
// toasts; the wording is here so a test can hold it.
//
// D28 (provisional): "Issued" is the live Done tag under another name, with
// exactly today's behaviour: no readiness check, no lock, no confirm.

// D24: toast timing is the toast engine's (`lib/toast`: `TOAST_DURATION_MS` for a success,
// and an error stays until it is dismissed). The Hearings page keeps no timing of its own.

export const RENAME_EMPTY_ERROR = "Enter a name";
export const RENAME_DESCRIPTION =
  "This is the name you see in your list. It isn't printed in the decision.";
export const DOWNLOAD_FAILED = "Failed to download document";

export function renameTitle(reference: string): string {
  return `Rename ${reference}`;
}

export const RENAMED = "Renamed";

export function renameFailedMessage(reference: string): string {
  return `Couldn't rename ${reference}. Try again.`;
}

export function issuedMessage(reference: string, issued: boolean): string {
  return issued
    ? `${reference} marked as issued`
    : `${reference} marked as not issued`;
}

export function updateFailedMessage(reference: string): string {
  return `Couldn't update ${reference}. Try again.`;
}

/** A stored decision that is not ready to issue: the server refused (409 `decision_not_ready`). */
export function notReadyMessage(reference: string): string {
  return `${reference} isn't ready to issue. Open it to finish the decision.`;
}

/** The label of the menu item that flips the state. */
export function issuedMenuLabel(isIssued: boolean): string {
  return isIssued ? "Mark as not issued" : "Mark as issued";
}

/** The name typed in the Rename dialog: trimmed, or the inline error. */
export function checkName(
  raw: string
): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim();
  return name ? { ok: true, name } : { ok: false, error: RENAME_EMPTY_ERROR };
}

/**
 * Sets or clears the Done tag of one dictation and records it. Throws when the
 * server did not accept the change (parity P-5: the old tag call swallowed the
 * error). Analytics fire only after the call succeeded, with the live names
 * and payloads.
 */
export async function setIssued(
  transcriptId: string,
  issued: boolean
): Promise<void> {
  if (issued) {
    await addTagToTranscriptionStrict(transcriptId, DONE_MEETING_TAG);
    track("marked_transcript_done", { transcriptId });
  } else {
    await removeTagFromTranscription(transcriptId, DONE_MEETING_TAG);
    track("unmarked_transcript_done", { transcriptId });
  }
}

/**
 * A row whose state comes from a stored decision (summary `decision.source` "decision"). Its
 * issued state is the decision's, so the Done tag cannot change it: it is issued through
 * `POST /api/decisions/{h}/status`.
 */
export function hasStoredDecision(item: HearingListItem): boolean {
  return item.decision.source === "decision";
}

/** Whether the row is issued now: the decision's own state for a stored decision, else the Done tag. */
export function isIssuedItem(item: HearingListItem): boolean {
  return hasStoredDecision(item)
    ? item.decision.state === "issued"
    : (item.meeting?.isDone ?? false);
}

/**
 * Issues, or takes back, one row. A stored decision goes through the decision status endpoint
 * (`issued`, or `draft` from issued, which keeps the issued version and makes a new draft); the
 * server decides whether it may be issued, and a refusal is thrown as the `DecisionError` it is
 * (`decision_not_ready` when the decision still has gaps). Any other row keeps the Done tag.
 * Resolves to false when the decision was already in the state asked for (nothing was sent).
 */
export async function setItemIssued(
  item: HearingListItem,
  issued: boolean
): Promise<boolean> {
  if (!hasStoredDecision(item)) {
    await setIssued(item.id, issued);
    return true;
  }
  const current = await getDecision(item.id);
  if ((current.state === "issued") === issued) return false;
  await setDecisionStatus(
    item.id,
    issued ? "issued" : "draft",
    current.version
  );
  track(issued ? "marked_transcript_done" : "unmarked_transcript_done", {
    transcriptId: item.id,
  });
  return true;
}

/** True for the server's refusal that a decision is not ready to issue. */
export function isNotReady(error: unknown): boolean {
  return error instanceof DecisionError && error.code === "decision_not_ready";
}

// ─── DIAAT-548b, hearings-7: bulk actions and delete ─────────────────────────

/** Dictation rows the Done tag can be set on (D28: recordings have no issued state in Phase 1). */
export function canMarkIssued(item: HearingListItem): boolean {
  return (
    item.source === "dictation" &&
    item.meeting !== undefined &&
    item.can.markIssued
  );
}

export interface BulkMarkResult {
  /** The state asked for. */
  issued: boolean;
  /** Rows whose issued state was changed. */
  changed: HearingListItem[];
  /** Dictation rows already in the state asked for (nothing was sent). */
  already: HearingListItem[];
  /** Recording rows in the selection: they have no issued state yet. */
  skipped: HearingListItem[];
  /** Rows the server refused or the call failed for. They stay selected. */
  failed: HearingListItem[];
  /**
   * Stored decisions the server refused to issue because they are not ready (`decision_not_ready`,
   * D4). Also in `failed`; named separately so the message can say why.
   */
  notReady: HearingListItem[];
}

/**
 * Sets or clears the issued state of the dictation rows of a selection, one at a
 * time as the live toolbar does (the Done tag, or the decision status for a stored decision). A failure on one row stops nothing: every
 * row gets its own result (parity P-5, D4). Analytics fire per row through
 * `setIssued`, after the call succeeded.
 */
export async function bulkMarkIssued(
  items: readonly HearingListItem[],
  issued: boolean
): Promise<BulkMarkResult> {
  const result: BulkMarkResult = {
    issued,
    changed: [],
    already: [],
    skipped: items.filter((item) => item.source === "recording"),
    failed: [],
    notReady: [],
  };
  for (const item of items) {
    if (!canMarkIssued(item)) continue;
    if (isIssuedItem(item) === issued) {
      result.already.push(item);
      continue;
    }
    try {
      if (await setItemIssued(item, issued)) result.changed.push(item);
      else result.already.push(item);
    } catch (error) {
      console.error("Error updating the issued state:", error);
      result.failed.push(item);
      if (isNotReady(error)) result.notReady.push(item);
    }
  }
  return result;
}

function skippedSentence(skipped: number, issued: boolean): string {
  const state = issued ? "issued" : "not issued";
  return skipped === 1
    ? `1 recording can't be marked as ${state} yet.`
    : `${skipped} recordings can't be marked as ${state} yet.`;
}

/** What to tell the person after a bulk mark. `ok` false is a failure that stays on screen. */
export function bulkMarkMessage(result: BulkMarkResult): {
  text: string;
  ok: boolean;
} {
  const { issued, changed, already, skipped, failed, notReady } = result;
  const state = issued ? "issued" : "not issued";
  const skippedText =
    skipped.length > 0 ? ` ${skippedSentence(skipped.length, issued)}` : "";
  if (failed.length > 0) {
    const notReadyKeys = new Set(notReady.map((item) => item.key));
    const names = (items: HearingListItem[]) =>
      items.map((item) => item.reference).join(", ");
    const other = failed.filter((item) => !notReadyKeys.has(item.key));
    const parts = [`${changed.length} marked`];
    if (notReady.length > 0) {
      parts.push(`${notReady.length} not ready to issue: ${names(notReady)}`);
    }
    if (other.length > 0) {
      parts.push(`${other.length} couldn't be updated: ${names(other)}`);
    }
    return {
      ok: false,
      text: `${parts.join(", ")}.${skippedText}`,
    };
  }
  if (changed.length === 0 && already.length > 0) {
    return {
      ok: true,
      text: `Selected hearings are already marked as ${state}.${skippedText}`,
    };
  }
  return {
    ok: true,
    text: `${changed.length} marked as ${state}.${skippedText}`,
  };
}

// Dictation: the API deletes the rows and the saved versions, not the generated
// document, so the copy says only that (D39: no unverified service facts).
export const DELETE_PERMANENT = "You can't undo this.";
export const DELETE_DICTATION_COPY =
  "This permanently deletes the dictated text and its saved versions.";
export const DELETE_RECORDING_COPY =
  "This permanently deletes the audio and transcript of every day of the hearing.";
export const DELETE_DOWNLOADED_NOTE =
  "Decisions you have already downloaded aren't affected.";
export const DICTATION_DELETE_FAILED = "Couldn't be deleted.";
export const RECORDING_DELETE_FAILED =
  "Not every recording of this hearing could be deleted. Try again.";

/** The words for hearings, with `hearing_records` on (D4): what goes with one, named, and what is kept. */
function hearingRecordsClause(items: readonly HearingListItem[]): string {
  const hearings = items.filter((item) => item.source === "recording");
  const withAudio = hearings.some(
    (item) => item.deleteVia !== "hearing-record"
  );
  const things = withAudio
    ? HEARING_DELETES_WITH_AUDIO
    : HEARING_DELETES_NO_AUDIO;
  const each = hearings.length > 1 ? "each hearing" : "the hearing";
  // DIAAT-542: a decision that is a draft again after "Make a new version" kept its issued version.
  const issued = hearings.some((item) => item.decision.state === "issued")
    ? `${ISSUED_DECISION_GOES} `
    : hearings.some((item) => item.decision.hasIssuedVersion)
      ? `${ISSUED_VERSION_GOES} `
      : "";
  return `permanently deletes ${things} of ${each}, and ${DECISION_VERSIONS}. ${issued}${DICTATIONS_KEPT}`;
}

/**
 * The sentences under the title, for what is being deleted. With `hearing_records` on, a hearing
 * names what goes with it: the transcript, notes and decision draft, an issued decision if there
 * is one, and that dictations are kept (D4). Off, the live wording, then that any saved notes and
 * decision go too.
 */
export function deleteDescription(
  items: readonly HearingListItem[],
  options: { hearingRecords?: boolean } = {}
): string {
  const dictations = items.some((item) => item.source === "dictation");
  const recordings = items.some((item) => item.source === "recording");
  if (options.hearingRecords && recordings) {
    const clause = hearingRecordsClause(items);
    return dictations
      ? `For dictations, this permanently deletes the dictated text and its saved versions. For hearings, it ${clause} ${DELETE_PERMANENT}`
      : `This ${clause} ${DELETE_PERMANENT}`;
  }
  if (dictations && recordings) {
    return `For dictations, this permanently deletes the dictated text and its saved versions. For recordings, it permanently deletes the audio and transcript of every day of the hearing. ${SAVED_WORK_GOES} ${DELETE_PERMANENT}`;
  }
  return recordings
    ? `${DELETE_RECORDING_COPY} ${SAVED_WORK_GOES} ${DELETE_PERMANENT}`
    : `${DELETE_DICTATION_COPY} ${DELETE_PERMANENT}`;
}

/** "{reference} · Dictation" or "{reference} · Recording, {n} days". */
export function deleteEntryLabel(item: HearingListItem): string {
  if (item.source === "dictation") return `${item.reference} · Dictation`;
  const days = item.recording.days;
  return days
    ? `${item.reference} · Recording, ${days} ${days === 1 ? "day" : "days"}`
    : `${item.reference} · Recording`;
}

export class DeleteHearingError extends Error {}

/** The route's own sentence from a failed delete (`{ error }` in the JSON body), if it sent one. */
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
    // No JSON body: the caller uses its own sentence.
  }
  return null;
}

/**
 * Deletes one list row and THROWS a `DeleteHearingError` carrying the reason
 * to show when it did not work (parity P-5: the old delete reported success
 * whatever happened). A dictation goes through the strict database call; a
 * recording hearing through `DELETE /api/hearings/{id}`, which removes every
 * day (a 404 there means it is already gone, which is what was asked for); a
 * hearing with no recording day through `DELETE /api/hearing-records/{id}`,
 * where a 404 is a failure.
 */
export async function deleteHearingItem(item: HearingListItem): Promise<void> {
  if (item.source === "dictation") {
    try {
      await deleteTranscriptionStrict(item.id);
    } catch (error) {
      console.error("Error deleting transcription:", error);
      throw new DeleteHearingError(DICTATION_DELETE_FAILED);
    }
    track("deleted_transcript", { transcriptId: item.id });
    return;
  }
  if (item.deleteVia === "hearing-record") {
    // A hearing with no recording day: the recording route does not know it, and a 404 here is
    // not "already gone" (nothing was deleted).
    try {
      await deleteHearingRecord(item.id);
    } catch (error) {
      console.error("Error deleting hearing record:", error);
      throw new DeleteHearingError(
        error instanceof HearingRecordsError
          ? error.message
          : RECORDING_DELETE_FAILED
      );
    }
    return;
  }
  let response: Response;
  try {
    response = await recordingFetch(
      apiPath(`/api/hearings/${encodeURIComponent(item.id)}`),
      { method: "DELETE" }
    );
  } catch (error) {
    console.error("Error deleting hearing:", error);
    throw new DeleteHearingError(RECORDING_DELETE_FAILED);
  }
  if (response.ok || response.status === 404) return;
  throw new DeleteHearingError(
    (await routeMessage(response)) ?? RECORDING_DELETE_FAILED
  );
}

export interface DeleteFailure {
  item: HearingListItem;
  reason: string;
}

export interface BulkDeleteResult {
  deleted: HearingListItem[];
  failed: DeleteFailure[];
}

/**
 * Deletes rows one at a time; one failing stops nothing. `onProgress` is told
 * how many have been tried.
 */
export async function bulkDelete(
  items: readonly HearingListItem[],
  onProgress?: (done: number, total: number) => void
): Promise<BulkDeleteResult> {
  const result: BulkDeleteResult = { deleted: [], failed: [] };
  let done = 0;
  for (const item of items) {
    try {
      await deleteHearingItem(item);
      result.deleted.push(item);
    } catch (error) {
      result.failed.push({
        item,
        reason:
          error instanceof DeleteHearingError
            ? error.message
            : DICTATION_DELETE_FAILED,
      });
    }
    done += 1;
    onProgress?.(done, items.length);
  }
  return result;
}

export function deletedCountMessage(count: number): string {
  return `${count} ${count === 1 ? "hearing" : "hearings"} deleted`;
}

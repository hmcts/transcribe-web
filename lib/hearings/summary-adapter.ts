import { isDoneMeeting } from "@/components/meetings-table/types";
import {
  formatHearingDate,
  formatHearingDates,
  isHearingDate,
} from "@/lib/recording/hearing-date";
import { DEFAULT_MEETING_TITLE } from "@/lib/utils";
import type { TranscriptionMetadata } from "@/src/api/generated/models/TranscriptionMetadata";
import { londonDayOf } from "./dates";
import {
  dictationItem,
  type RecordingHearing,
  recordingItem,
} from "./list-model";
import { recordingHearingHref } from "./routes";
import { statusOf } from "./status";
import type { SummaryItem } from "./summary-api";
import type { DecisionState, HearingListItem, RecordingState } from "./types";

// DIAAT-549b, DIAAT-548, D29: the Phase 2 adapter. A row of the hearing summary
// API becomes a `HearingListItem`, and its status is decided by `statusOf` (the
// one place, D3) from the full inputs: the decision state, the recording state,
// a failed day, the passages to check. Pure: no React, no fetch, no clock.
//
// D20 still holds: a hearing and a dictation are separate rows, keyed
// `recording:<id>` and `dictation:<id>`. The UI renders what the API gives and
// never decides who may see a party name (D12).

/**
 * What a row says when the API gave no case reference (none, or not allowed to show it, D12).
 * TODO(content): invented placeholder copy, for the content designer to confirm or replace
 * (see BD-hearings-13-9). It is the row's `reference`, so it also reaches search, sort and the
 * accessible names until the designer decides.
 */
export const NO_REFERENCE_LABEL = "No case reference";

export interface SummaryMapInputs {
  /** The live dictation rows by id (the transcripts provider): a dictation's tags, document and preview need them. */
  dictations: ReadonlyMap<string, TranscriptionMetadata>;
  /**
   * The Phase 1 recordings list read beside the summary (one list request, never one per row),
   * by hearing id. The summary has no file names, upload time, stage or error text yet
   * (BD-hearings-13-1): a hearing row takes those from here when it is listed. Optional: a
   * hearing not in it (or no list at all) keeps what the summary says.
   */
  recordings?: ReadonlyMap<string, RecordingHearing>;
  now: Date;
  /** `hearing_workspace`: a hearing opens the workspace, not the old page. Default off. */
  workspaceOn?: boolean;
}

/** A dictation the provider has not (yet) listed: the fields a row and its preview need, from the summary. */
function fallbackMetadata(item: SummaryItem): TranscriptionMetadata {
  return {
    id: item.id,
    title:
      item.case_reference?.trim() ||
      item.template?.name?.trim() ||
      DEFAULT_MEETING_TITLE,
    created_datetime: item.created_at,
    updated_datetime: item.updated_at,
    is_showable_in_ui: true,
    // The Done tag, only as far as the API says the decision is issued.
    tags: item.decision.state === "issued" ? ["Done"] : [],
    document_blob_path: null,
  };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The recording state of the row's own vocabulary. "partial" (some days failed, others did not) is a failure to the status. */
function recordingStateOf(item: SummaryItem): RecordingState {
  switch (item.recording.state) {
    case "processing":
      return "processing";
    case "ready":
      return "ready";
    case "failed":
    case "partial":
      return "failed";
    default:
      return "none";
  }
}

/**
 * The decision state `statusOf` is given. The API's `decision.state` is the
 * decision's own; a hearing with notes, or one the API calls "drafting" while
 * it has no decision (answers to the template's questions, which the counts
 * leave out), is a decision being drafted (D3 rule 4, Appendix A).
 */
function decisionInputOf(item: SummaryItem): DecisionState {
  if (item.decision.state !== "none") return item.decision.state;
  const notes = item.notes;
  if (notes && (notes.words > 0 || notes.sections > 0)) return "draft";
  return item.status === "drafting" ? "draft" : "none";
}

/** The day line of a hearing of several days, as the Phase 1 notes word it. */
function failureNoteOf(
  item: SummaryItem,
  live: HearingListItem | null
): string | null {
  const failed = item.recording.days_failed;
  if (failed === 0) return null;
  // The job's own error text (Phase 1) when the live list has it; else the count.
  return live?.failureNote || `${plural(failed, "day", "days")} failed`;
}

function progressNoteOf(item: SummaryItem): string | null {
  const { days, days_complete: complete } = item.recording;
  if (days < 2 || complete === 0 || complete >= days) return null;
  return `${complete} of ${plural(days, "day", "days")} complete`;
}

/** The first-to-last range of a hearing of several days, from the live list's days (2.3.1). */
function liveRangeOf(
  live: RecordingHearing | undefined
): { date: string; label: string } | null {
  const dates = (live?.row.days ?? [])
    .map((day) => day.hearingDate)
    .filter((value): value is string => !!value && isHearingDate(value))
    .sort((a, b) => a.localeCompare(b));
  if (dates.length < 2 || dates[0] === dates[dates.length - 1]) return null;
  const first = dates[0];
  const last = dates[dates.length - 1];
  return { date: last, label: formatHearingDates(first, last, "short") };
}

function recordingDatesOf(
  item: SummaryItem,
  live: RecordingHearing | undefined
): {
  date: string | null;
  label: string;
} {
  const range = liveRangeOf(live);
  if (range) return range;
  const own = item.hearing_date;
  if (own && isHearingDate(own)) {
    return { date: own, label: formatHearingDate(own, "short") };
  }
  const created = londonDayOf(item.created_at);
  return {
    date: created,
    label: created ? formatHearingDate(created, "short") : "Unknown date",
  };
}

function updatedAtOf(item: SummaryItem): string | null {
  return item.last_activity_at ?? item.updated_at ?? item.created_at;
}

/** A transcript that is ready and has no passage count yet (null is "not known", never 0). */
export function passagesPendingOf(item: SummaryItem): boolean {
  return (
    item.kind === "hearing" &&
    item.recording.state === "ready" &&
    item.recording.passages_to_check === null
  );
}

function hearingRow(
  item: SummaryItem,
  inputs: SummaryMapInputs
): HearingListItem {
  const state = recordingStateOf(item);
  const { recording } = item;
  const liveHearing = inputs.recordings?.get(item.id);
  // What the summary cannot say yet: file names, the in-flight job, the error text.
  const live = liveHearing
    ? recordingItem(liveHearing, inputs.workspaceOn)
    : null;
  const { date, label } = recordingDatesOf(item, liveHearing);
  const words = item.notes?.words ?? 0;
  const decisionState = decisionInputOf(item);
  return {
    key: `recording:${item.id}`,
    source: "recording",
    id: item.id,
    reference: item.case_reference?.trim() || NO_REFERENCE_LABEL,
    hearingTypes: [],
    templateName: item.template?.name ?? null,
    party: item.party ?? null,
    ...(live?.audioFileNames?.length
      ? { audioFileNames: live.audioFileNames }
      : {}),
    date,
    dateLabel: label,
    updatedAt: updatedAtOf(item),
    recording: {
      state,
      ...(state === "processing" && recording.progress_percent !== null
        ? { progress: recording.progress_percent }
        : {}),
      // The stage and the time estimate of the Today card need the job's upload time, length and
      // progress, which only the live list has; the summary's state decides whether it applies.
      ...(state === "processing" && live?.recording.job
        ? { job: live.recording.job }
        : {}),
      ...(recording.days > 0
        ? {
            days: recording.days,
            daysComplete: recording.days_complete,
            daysFailed: recording.days_failed,
          }
        : {}),
      reviewCount: recording.passages_to_check,
      ...(passagesPendingOf(item) ? { passagesPending: true } : {}),
    },
    notes: {
      words,
      present: words > 0 || (item.notes?.sections ?? 0) > 0,
    },
    decision: {
      // The same state the status is given, so the icon and the status word agree (a hearing
      // with notes and no decision is "draft" for both). `source` stays the API's, so the
      // resume card ignores a draft that is not a stored decision.
      state: decisionState,
      missing: item.decision.missing,
      hasDocument: false,
      source: item.decision.source,
      hasIssuedVersion: item.decision.has_issued_version === true,
    },
    status: statusOf({
      decision: decisionState,
      recording: state,
      failed: recording.days_failed > 0,
      reviewCount: recording.passages_to_check,
    }),
    failureNote: failureNoteOf(item, live),
    progressNote: progressNoteOf(item),
    open: {
      kind: "href",
      href: recordingHearingHref(item.id, inputs.workspaceOn),
    },
    // A hearing with no recording day is deleted through the hearing-records route (D4).
    ...(recording.days === 0 ? { deleteVia: "hearing-record" as const } : {}),
    // Phase 1 behaviour: only a delete, and no rename (D41) or issue until the Decision work (D28).
    can: { rename: false, download: false, markIssued: false, delete: true },
  };
}

function dictationRow(
  item: SummaryItem,
  inputs: SummaryMapInputs
): HearingListItem {
  const live = inputs.dictations.get(item.id);
  const base = dictationItem(live ?? fallbackMetadata(item), inputs.now);
  // The Done tag is what issues a dictation (D28) and the live list updates it the moment it is
  // changed; the summary catches up on its next read. Where the live row is there it decides
  // "issued"; the summary says the rest (a submitted dictation is a decision in draft).
  // A stored decision (`source` "decision") is issued through the decision status endpoint, which
  // the Done tag does not follow: its own state decides.
  const issued =
    live && item.decision.source !== "decision"
      ? isDoneMeeting(live.tags)
      : item.decision.state === "issued";
  const decisionState: DecisionState = issued
    ? "issued"
    : item.decision.state === "none"
      ? "none"
      : "draft";
  return {
    ...base,
    templateName: item.template?.name ?? null,
    party: item.party ?? null,
    updatedAt: updatedAtOf(item) ?? base.updatedAt,
    decision: {
      ...base.decision,
      state: decisionState,
      missing: item.decision.missing,
      source: item.decision.source,
      hasIssuedVersion: item.decision.has_issued_version === true,
    },
    status: statusOf({
      decision: decisionState,
      recording: "none",
      reviewCount: null,
    }),
  };
}

/** One summary row as a list row. */
export function summaryItemToListItem(
  item: SummaryItem,
  inputs: SummaryMapInputs
): HearingListItem {
  return item.kind === "dictation"
    ? dictationRow(item, inputs)
    : hearingRow(item, inputs);
}

/** The whole page, in the API's order. Dictation rows keep the provider's `is_showable_in_ui` out of it: the API already applied that rule. */
export function buildSummaryItems(
  items: readonly SummaryItem[],
  inputs: SummaryMapInputs
): HearingListItem[] {
  return items.map((item) => summaryItemToListItem(item, inputs));
}

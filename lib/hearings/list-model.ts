import { format } from "date-fns";
import {
  extractHearingTypes,
  isDoneMeeting,
  type MeetingRow,
} from "@/components/meetings-table/types";
import {
  formatHearingDate,
  formatHearingDates,
  isHearingDate,
} from "@/lib/recording/hearing-date";
import type { HearingRow } from "@/lib/recording/hearing-rows";
import { DEFAULT_MEETING_TITLE } from "@/lib/utils";
import type { TranscriptionMetadata } from "@/src/api/generated/models/TranscriptionMetadata";
import { formatReadableDate, londonDayOf } from "./dates";
import { recordingHearingHref } from "./routes";
import {
  daysCompleteNote,
  statusOfDictation,
  statusOfRecording,
} from "./status";
import type { HearingListItem, RecordingState } from "./types";

// DIAAT-548a, D20: the Phase 1 adapter. Two live sources become two kinds of
// row; there is no merge by case number, ever (keys are `dictation:<id>` and
// `recording:<id>`). Pure: no React, no fetch, no clock (callers pass `now`).
// Phase 2 (the hearing summary API, D29) replaces this module's inputs and
// keeps HearingListItem.

/** A recording hearing as the list needs it: the live row plus what the row drops. */
export interface RecordingHearing {
  row: HearingRow;
  /** The hearing's own `updatedAt`, when the API gave one. */
  updatedAt: string | null;
}

/**
 * ok: listed. off: switched off or not used here (says why on the list).
 * error: could not load. unused: this user's role has no such source, so
 * there is nothing to say about it.
 */
export type SourceState = "ok" | "off" | "error" | "unused";

export interface HearingSources {
  dictation: SourceState;
  recording: SourceState;
}

export interface SourceInputs {
  canDictate: boolean;
  dictationEnabled: boolean;
  dictationFailed?: boolean;
  canOwnRecordings: boolean;
  /** The jurisdiction uses hearing recordings (DIAAT-330). */
  hasHearingRecordings: boolean;
  recordingFailed: boolean;
}

/** 2.3.3: which sources list, and why one does not. A role without a permission has no notice. */
export function sourcesOf(inputs: SourceInputs): HearingSources {
  const dictation: SourceState = !inputs.canDictate
    ? "unused"
    : !inputs.dictationEnabled
      ? "off"
      : inputs.dictationFailed
        ? "error"
        : "ok";
  const recording: SourceState = !inputs.canOwnRecordings
    ? "unused"
    : !inputs.hasHearingRecordings
      ? "off"
      : inputs.recordingFailed
        ? "error"
        : "ok";
  return { dictation, recording };
}

// ---------------------------------------------------------------------------
// Dictations
// ---------------------------------------------------------------------------

/** The live row the preview sheet takes (components/meetings-table/types.ts). */
export function meetingRowOf(
  meeting: TranscriptionMetadata,
  now: Date
): MeetingRow {
  const created = meeting.created_datetime
    ? new Date(meeting.created_datetime)
    : null;
  const timestamp = created?.getTime() ?? Number.NaN;
  return {
    id: meeting.id,
    title: meeting.title?.trim() || DEFAULT_MEETING_TITLE,
    createdDatetime: meeting.created_datetime,
    createdLabel: formatReadableDate(meeting.created_datetime, now),
    createdExactLabel:
      created && Number.isFinite(timestamp)
        ? format(created, "dd/MM/yyyy 'at' HH:mm")
        : "Unknown date",
    createdTimestamp: Number.isFinite(timestamp) ? timestamp : 0,
    hearingTypes: extractHearingTypes(meeting.tags),
    isDone: isDoneMeeting(meeting.tags),
    documentBlobPath: meeting.document_blob_path ?? null,
    source: meeting,
  };
}

export function dictationItem(
  meeting: TranscriptionMetadata,
  now: Date
): HearingListItem {
  const row = meetingRowOf(meeting, now);
  const { status, failureNote } = statusOfDictation({ tags: meeting.tags });
  const hasDocument =
    row.documentBlobPath !== null && row.documentBlobPath !== "";
  return {
    key: `dictation:${meeting.id}`,
    source: "dictation",
    id: meeting.id,
    reference: row.title,
    hearingTypes: row.hearingTypes,
    templateName: null,
    party: null,
    date: londonDayOf(meeting.created_datetime),
    dateLabel: row.createdLabel,
    updatedAt: meeting.updated_datetime ?? meeting.created_datetime,
    recording: { state: "none" },
    // A listed dictation always has its dictated text; the list data has no word count.
    notes: { words: null, present: true },
    decision: {
      state: row.isDone ? "issued" : "none",
      hasDocument,
    },
    status,
    failureNote,
    meeting: row,
    open: { kind: "sheet" },
    can: {
      rename: true,
      download: hasDocument,
      markIssued: true,
      delete: true,
    },
  };
}

// ---------------------------------------------------------------------------
// Recordings
// ---------------------------------------------------------------------------

function recordingStateOf(row: HearingRow): RecordingState {
  const failedDays = row.days?.filter((day) => day.status === "FAILED") ?? [];
  if (failedDays.length > 0 || row.status === "FAILED") return "failed";
  // A status the web does not know counts as still being prepared (row 10).
  if (row.status === "COMPLETED") {
    const running = row.days?.some((day) => day.status !== "COMPLETED");
    return running ? "processing" : "ready";
  }
  return "processing";
}

/** 2.3.1: the hearing date(s), else the day it was uploaded. */
function recordingDates(row: HearingRow): {
  date: string | null;
  label: string;
} {
  const dates = (
    row.days ? row.days.map((day) => day.hearingDate) : [row.hearingDate]
  )
    .filter((value): value is string => !!value && isHearingDate(value))
    .sort((a, b) => a.localeCompare(b));
  if (dates.length > 0) {
    const first = dates[0];
    const last = dates[dates.length - 1];
    return { date: last, label: formatHearingDates(first, last, "short") };
  }
  const uploaded = londonDayOf(row.uploadedAt);
  return {
    date: uploaded,
    label: uploaded ? formatHearingDate(uploaded, "short") : "Unknown date",
  };
}

/** The file names the live Recordings search matches: the row's and each day's. */
function audioFileNamesOf(row: HearingRow): string[] {
  const names = [
    row.audioFileName,
    ...(row.days ?? []).map((d) => d.audioFileName),
  ];
  return Array.from(new Set(names.filter((name) => !!name)));
}

/** The job whose stage, length and start the Today card reports (the day in progress, else the row). */
function inFlightJobOf(
  row: HearingRow
): NonNullable<HearingListItem["recording"]["job"]> {
  const job = row.inFlightDay ?? row;
  return {
    uploadedAt: job.uploadedAt,
    audioDurationSeconds: job.audioDurationSeconds,
    progress: job.progress,
  };
}

/**
 * `workspaceOn` is `hearing_workspace`: the row opens the workspace's Transcript tab, else the old
 * hearing page. Defaults to off, the old page, as before the cutover.
 */
export function recordingItem(
  hearing: RecordingHearing,
  workspaceOn = false
): HearingListItem {
  const { row } = hearing;
  const { status, failureNote } = statusOfRecording({
    status: row.status,
    days: row.days,
    errorMessage: row.errorMessage,
  });
  const state = recordingStateOf(row);
  const { date, label } = recordingDates(row);
  const total = row.days?.length;
  return {
    key: `recording:${row.id}`,
    source: "recording",
    id: row.id,
    reference: row.caseReference,
    hearingTypes: [],
    templateName: null,
    party: null,
    audioFileNames: audioFileNamesOf(row),
    date,
    dateLabel: label,
    updatedAt: hearing.updatedAt ?? row.uploadedAt ?? null,
    recording: {
      state,
      ...(state === "processing"
        ? {
            progress: row.inFlightDay?.progressPercent ?? row.progressPercent,
            job: inFlightJobOf(row),
          }
        : {}),
      ...(total
        ? {
            days: total,
            daysComplete: row.days?.filter((d) => d.status === "COMPLETED")
              .length,
            daysFailed: row.days?.filter((d) => d.status === "FAILED").length,
          }
        : {}),
      reviewCount: null,
    },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status,
    failureNote,
    progressNote: daysCompleteNote(row.days),
    open: { kind: "href", href: recordingHearingHref(row.id, workspaceOn) },
    can: { rename: false, download: false, markIssued: false, delete: true },
  };
}

// ---------------------------------------------------------------------------
// Both
// ---------------------------------------------------------------------------

export interface HearingListInputs {
  /** Already limited to a user who may dictate with dictation on; this still drops `is_showable_in_ui: false`. */
  dictations: readonly TranscriptionMetadata[];
  /** Hearings with at least one day (the live filter is applied where they are fetched). */
  recordings: readonly RecordingHearing[];
  now: Date;
  /** `hearing_workspace`: a recording row opens the workspace, not the old page. Default off. */
  workspaceOn?: boolean;
}

/**
 * Dictations first, then recordings, each in the order its source gave. The
 * rows are never merged (D20): the same reference on both is two rows. The
 * order the user sees is the list state's to decide (hearings-4).
 */
export function buildHearingItems(
  inputs: HearingListInputs
): HearingListItem[] {
  return [
    ...inputs.dictations
      .filter((meeting) => meeting.is_showable_in_ui)
      .map((meeting) => dictationItem(meeting, inputs.now)),
    ...inputs.recordings.map((hearing) =>
      recordingItem(hearing, inputs.workspaceOn)
    ),
  ];
}

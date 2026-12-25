import { isDoneMeeting } from "@/components/meetings-table/types";
import { counted, countUnit } from "@/lib/recording/recording-label";
import type { DecisionState, HearingStatus, RecordingState } from "./types";

// DIAAT-549b: the hearing status, decided once. The Hearings list, Today, the
// header and the palette all import this module. Pure: no React, no date, no
// fetch. The table it implements is docs/hearing-status-mapping.md (DIAAT-549a).

/** The vocabulary in display order (also the sort order). */
export const HEARING_STATUS_ORDER: readonly HearingStatus[] = [
  "draft",
  "transcribing",
  "review",
  "drafting",
  "ready",
  "issued",
  "attention",
];

/** Exact strings, sentence case (AC-X14). Never "Done", "Pending", etc. */
export const HEARING_STATUS_LABEL: Record<HearingStatus, string> = {
  draft: "Draft",
  transcribing: "Transcribing",
  review: "Needs review",
  drafting: "Drafting decision",
  ready: "Ready to issue",
  issued: "Issued",
  attention: "Needs attention",
};

/**
 * Rank for sorting by status: vocabulary order, not alphabetical (the
 * prototype sorts by its internal key, which only looks alphabetical).
 */
export const STATUS_SORT_RANK: Record<HearingStatus, number> =
  Object.fromEntries(
    HEARING_STATUS_ORDER.map((status, index) => [status, index])
  ) as Record<HearingStatus, number>;

export interface StatusInputs {
  decision: DecisionState;
  recording: RecordingState;
  /** A current transcription or save failure, beyond a failed recording. */
  failed?: boolean;
  /** An explicit issued flag, as the decision state's alternative. */
  issued?: boolean;
  /** Words (or passages) to check; null when not known (Phase 1). */
  reviewCount: number | null;
}

/**
 * The first that applies (D3): 1 Issued, 2 Needs attention, 3 Ready to issue
 * (only from an explicit decision state, never inferred from completeness),
 * 4 Drafting decision, 5 Needs review, 6 Transcribing, 7 Draft. Any input it
 * does not recognise falls through to Draft: never blank, never a throw.
 */
export function statusOf(inputs: StatusInputs): HearingStatus {
  if (inputs.decision === "issued" || inputs.issued === true) return "issued";
  if (inputs.failed === true || inputs.recording === "failed") {
    return "attention";
  }
  if (inputs.decision === "ready") return "ready";
  if (inputs.decision === "draft") return "drafting";
  if (
    inputs.recording === "ready" &&
    inputs.reviewCount !== null &&
    inputs.reviewCount > 0
  ) {
    return "review";
  }
  if (inputs.recording === "processing") return "transcribing";
  return "draft";
}

export interface StatusResult {
  status: HearingStatus;
  /** Why it needs attention, when there is something to say. */
  failureNote: string | null;
}

/** Row 1 and 2: the Done tag is Issued (D28, a relabel); no tag is Draft. */
export function statusOfDictation(input: {
  tags?: readonly string[] | null;
}): StatusResult {
  const tags = input.tags ? [...input.tags] : [];
  return {
    status: statusOf({
      decision: isDoneMeeting(tags) ? "issued" : "none",
      recording: "none",
      reviewCount: null,
    }),
    failureNote: null,
  };
}

// The statuses a job or a day can have today (JobStatus). Anything else is
// unknown and counts as still being prepared, as the live
// `STATUS_MAP[day.status] ?? "PENDING"` does (row 10).
const KNOWN_JOB_STATUSES = new Set([
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
]);

const warned = new Set<string>();

function warnOnce(value: unknown): void {
  const key = String(value);
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(
    `Unknown recording status "${key}"; showing it as Transcribing.`
  );
}

function isKnown(status: unknown): boolean {
  return typeof status === "string" && KNOWN_JOB_STATUSES.has(status);
}

/**
 * The shape hearingRow() produces, as plain inputs: the recording-side module
 * is not imported. `days` is present only for a hearing of several days.
 */
export interface RecordingStatusInput {
  status: string;
  days?: readonly { status: string; hearingDate?: string }[] | null;
  /** A single-day job's error text, kept as the failure note. */
  errorMessage?: string | null;
}

function failedDaysNote(
  days: readonly { status: string; hearingDate?: string }[],
  failed: number
): string {
  // Same wording as dayStatusNotes() in lib/recording/hearing-rows.ts, which
  // a test keeps in step.
  const unit = countUnit(
    days.map((day) => ({ hearingDate: day.hearingDate ?? "" }))
  );
  return `${counted(failed, unit)} failed`;
}

/**
 * The neutral "2 of 3 days complete" note under the badge of a hearing of
 * several days, parity P-2. Same wording and same condition as
 * dayStatusNotes() in lib/recording/hearing-rows.ts (a test keeps them in
 * step): shown only while some, not all, of the days are complete.
 */
export function daysCompleteNote(
  days: readonly { status: string; hearingDate?: string }[] | null | undefined
): string | null {
  if (!days || days.length < 2) return null;
  const complete = days.filter((day) => day.status === "COMPLETED").length;
  if (complete === 0 || complete >= days.length) return null;
  const unit = countUnit(
    days.map((day) => ({ hearingDate: day.hearingDate ?? "" }))
  );
  return `${complete} of ${counted(days.length, unit)} complete`;
}

/**
 * Rows 3 to 10. A hearing of several days looks at its days for a FAILED one
 * before the roll-up status, so a failure beside a day still running is not
 * hidden by processing winning the roll-up. `statusLabel` (set only by
 * transcriptRow() for the Transcripts table) is not read.
 */
export function statusOfRecording(input: RecordingStatusInput): StatusResult {
  const days = input.days && input.days.length > 1 ? input.days : null;
  if (days) {
    const failed = days.filter((day) => day.status === "FAILED").length;
    if (failed > 0) {
      return {
        status: "attention",
        failureNote: failedDaysNote(days, failed),
      };
    }
  }
  if (input.status === "FAILED") {
    return { status: "attention", failureNote: input.errorMessage || null };
  }
  const unknown = [
    ...(isKnown(input.status) ? [] : [input.status]),
    ...(days ? days.filter((day) => !isKnown(day.status)) : []).map(
      (day) => day.status
    ),
  ];
  for (const value of unknown) warnOnce(value);
  const stillRunning =
    unknown.length > 0 ||
    input.status === "PENDING" ||
    input.status === "PROCESSING" ||
    (days?.some(
      (day) => day.status === "PENDING" || day.status === "PROCESSING"
    ) ??
      false);
  return {
    status: statusOf({
      decision: "none",
      recording: stillRunning ? "processing" : "ready",
      reviewCount: null,
    }),
    failureNote: null,
  };
}

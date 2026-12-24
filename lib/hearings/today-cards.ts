import {
  computeElapsedSeconds,
  computeProcessingProgress,
  estimateStartedAt,
  formatDuration,
  progressMessages,
} from "@/lib/recording/progress";
import type { HearingListItem } from "./types";

// DIAAT-552b: what the transcribing and needs-attention cards of Today say.
// Pure: the clock is passed in, nothing is fetched.

/** Recording hearings being transcribed now, in the order the list gave them. */
export function transcribingItems(
  items: readonly HearingListItem[]
): HearingListItem[] {
  return items.filter(
    (item) => item.source === "recording" && item.status === "transcribing"
  );
}

/** Recording hearings whose transcription failed (the Needs attention status). */
export function attentionItems(
  items: readonly HearingListItem[]
): HearingListItem[] {
  return items.filter(
    (item) => item.source === "recording" && item.status === "attention"
  );
}

/**
 * Recording hearings whose transcript is ready and has passages to check
 * (DIAAT-552b, D29: the count is the API's, `passages_to_check`), and the ones
 * whose count the API has not worked out yet (`recording.passagesPending`: listed
 * and said to be being checked, never given an invented count). A null count
 * from Phase 1, which never has one, is not listed. One that is Issued is
 * finished work and is not asked for again. In the order the list gave them.
 */
export function reviewItems(
  items: readonly HearingListItem[]
): HearingListItem[] {
  return items.filter(
    (item) =>
      item.source === "recording" &&
      item.recording.state === "ready" &&
      ((item.recording.reviewCount ?? 0) > 0 ||
        item.recording.passagesPending === true) &&
      item.status !== "issued"
  );
}

export interface TranscribingSummary {
  /** 0-100, or undefined when nothing meaningful can be said (an indeterminate bar). */
  percent: number | undefined;
  /** "about 9m left", "less than a minute left", "Taking longer than usual"; null when the estimate is not known. */
  estimate: string | null;
  /** The sentences of progressMessages joined with " · " ("" when there are none). */
  stage: string;
}

/**
 * The live model of lib/recording/progress.ts, as the card shows it. `now` is
 * null until the client has a clock (server render and first hydration frame):
 * then the time-based parts are left out rather than guessed, as JobProgress
 * does.
 */
export function transcribingSummary(
  item: HearingListItem,
  now: Date | null
): TranscribingSummary {
  const job = item.recording.job;
  const stage = progressMessages(job?.audioDurationSeconds, job?.progress).join(
    " · "
  );
  if (!job || now === null) {
    // Without the job there is only the percentage the list row carried.
    return {
      percent: job ? undefined : item.recording.progress,
      estimate: null,
      stage,
    };
  }
  const model = computeProcessingProgress({
    status: "PROCESSING",
    elapsedSeconds: computeElapsedSeconds(
      estimateStartedAt(job.uploadedAt, job.progress),
      now
    ),
    audioDurationSeconds: job.audioDurationSeconds,
    progress: job.progress,
  });
  let estimate: string | null = null;
  if (model.overrun) {
    estimate = "Taking longer than usual";
  } else if (model.remainingSeconds !== undefined) {
    estimate =
      model.remainingSeconds < 30
        ? "less than a minute left"
        : `about ${formatDuration(model.remainingSeconds)} left`;
  }
  return { percent: model.barPercent, estimate, stage };
}

/**
 * Which hearings have finished transcribing since `previous` (the keys that
 * were being transcribed, with their references): the ones that are still on
 * the list and now have a transcript. One that failed is the Needs attention
 * card's to say, and one that vanished (deleted) is not announced.
 */
export function finishedTranscribing(
  previous: ReadonlyMap<string, string>,
  items: readonly HearingListItem[]
): string[] {
  const finished: string[] = [];
  for (const item of items) {
    if (
      previous.has(item.key) &&
      item.source === "recording" &&
      item.recording.state === "ready"
    ) {
      finished.push(item.reference);
    }
  }
  return finished;
}

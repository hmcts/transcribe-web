"use client";

import { AudioWaveform, Check, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Progress } from "@/components/ui/progress";
import {
  useHearingsListHref,
  useUploadAgainHref,
} from "@/hooks/use-hearings-list-href";
import { addRecordingHref as hearingAddRecordingHref } from "@/lib/hearings/routes";
import {
  barPercentAt,
  computeElapsedSeconds,
  formatDuration,
} from "@/lib/recording/progress";
import { dayName, dayReference } from "@/lib/recording/recording-label";
import { RECORDING_HOME } from "@/lib/recording/routes";
import type { HearingDay, TranscriptionJob } from "@/lib/recording/types";
import { useNow } from "@/lib/recording/use-now";
import { toast } from "@/lib/toast";
import {
  DeleteHearingFailed,
  deleteRecordingHearing,
  focusListHeadingWhenArrived,
  NOT_EVERY_RECORDING_DELETED,
} from "@/lib/workspace/delete-hearing";

// What the Transcript tab says when the recording has no transcript to show yet (DIAAT-557;
// prototype 2471-2494): processing, failed, and (from 2c) no recording at all.

/** The five stages the API's `progress.stage` is shown as (prototype 2472). */
export const TRANSCRIPTION_STAGES = [
  "Waiting to start",
  "Preparing audio",
  "Transcribing",
  "Finishing",
  "Ready",
] as const;

/**
 * Which of the stages the job is at, from the API's stage (DIAAT-435); an API before it only says
 * PENDING (the recording is being prepared, DIAAT-408) or PROCESSING. "Ready" is never current
 * here: a job that is ready has a transcript and this state is not shown.
 */
export function currentStageIndex(
  job: Pick<TranscriptionJob, "status" | "progress">
): number {
  switch (job.progress?.stage) {
    case "queued":
      return 0;
    case "preparing":
      return 1;
    case "transcribing":
      return 2;
    case "assembling":
      return 3;
    default:
      return job.status === "PENDING" ? 1 : 2;
  }
}

/**
 * The bar's percentage: the live model of `JobProgress` (DIAAT-244, 435) with its time-left half
 * left out. There is no data for minutes left (PLAN section 3, row 552), so none is shown.
 * `undefined` until the clock is there (the server render) and while the model has no number
 * (queued, preparing, an unknown audio length): the bar is then indeterminate.
 */
function useBarPercent(
  job: Pick<
    TranscriptionJob,
    "status" | "progress" | "uploadedAt" | "audioDurationSeconds"
  >
): number | undefined {
  const now = useNow();
  return now === null ? undefined : barPercentAt(job, now);
}

/** The part count while a split recording is being transcribed: "2 of 3 parts". */
function partsText(job: Pick<TranscriptionJob, "progress">): string | null {
  const progress = job.progress;
  if (
    progress?.stage === "transcribing" &&
    progress.partsTotal != null &&
    progress.partsTotal > 1
  ) {
    return `${Math.min(progress.partsDone, progress.partsTotal)} of ${progress.partsTotal} parts`;
  }
  return null;
}

/** "2h 36m of audio", or nothing while the length is not known. */
function audioLength(job: Pick<TranscriptionJob, "audioDurationSeconds">) {
  const seconds = job.audioDurationSeconds;
  return seconds != null && seconds > 0
    ? `${formatDuration(seconds)} of audio`
    : null;
}

/** The sentences the live page says, kept word for word (DIAAT-408; D39: no promise to notify). */
function whatIsHappening(status: TranscriptionJob["status"]): string {
  return status === "PENDING"
    ? "Your recording is being prepared for transcription. A long recording can take a few minutes. This page updates automatically — no need to refresh."
    : "Transcription is still in progress. This page updates automatically — no need to refresh.";
}

/**
 * The bar, and the five stages with the current one marked `aria-current="step"`. A stage done is
 * ticked and says so in words; the current one is bold, so colour is not the only carrier.
 */
function Stages({ job, label }: { job: TranscriptionJob; label: string }) {
  const percent = useBarPercent(job);
  const current = currentStageIndex(job);
  const parts = partsText(job);
  return (
    <div>
      <Progress
        aria-label={label}
        aria-valuetext={`${TRANSCRIPTION_STAGES[current]}${parts ? `, ${parts}` : ""}`}
        value={percent}
        className="my-4"
      />
      <ol
        aria-label="Stages"
        className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground"
      >
        {TRANSCRIPTION_STAGES.map((stage, index) => (
          <li
            key={stage}
            aria-current={index === current ? "step" : undefined}
            className={
              index === current ? "font-semibold text-foreground" : undefined
            }
          >
            {index < current ? (
              <>
                <Check
                  aria-hidden="true"
                  className="mr-0.5 inline size-3 align-[-1px]"
                />
                {stage}
                <span className="sr-only"> (done)</span>
              </>
            ) : (
              stage
            )}
            {index === current && parts ? ` · ${parts}` : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Elapsed({ job }: { job: Pick<TranscriptionJob, "uploadedAt"> }) {
  const now = useNow();
  if (now === null) return null;
  return (
    <span>
      Elapsed: {formatDuration(computeElapsedSeconds(job.uploadedAt, now))}
    </span>
  );
}

/**
 * A day of several that is being prepared or transcribed: the sentence, the bar and the stages
 * inside its own section (the old page's `JobProgress` without the time-left estimate).
 */
export function DayProcessing({ day }: { day: HearingDay }) {
  return (
    <div className="p-4">
      <p className="text-sm text-muted-foreground">
        {whatIsHappening(day.status)}
      </p>
      <Stages
        job={day}
        label={`Transcription progress of ${dayReference(day)}`}
      />
    </div>
  );
}

/**
 * The only recording is being prepared or transcribed (prototype 2471-2483): a card with a
 * "Transcribing" badge, the audio length, a heading, what is happening, the bar and the stages.
 * No time left (no data), no "we'll let you know" (nothing sends one, D39), no "Dictate notes now"
 * or "Fill in details" (their tabs do not apply to a recording hearing before 2c).
 */
export function ProcessingState({ job }: { job: TranscriptionJob }) {
  const length = audioLength(job);
  return (
    <section
      aria-labelledby="processing-heading"
      data-slot="processing-state"
      className="rounded-lg border border-border p-6"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="blue">
          {/* The dot pulses only where motion is allowed; with reduced motion it is still. */}
          <span
            aria-hidden="true"
            data-slot="transcribing-dot"
            className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
          />
          Transcribing
        </Badge>
        {length && (
          <span className="text-sm text-muted-foreground">{length}</span>
        )}
        <span className="text-sm text-muted-foreground">
          <Elapsed job={job} />
        </span>
      </div>
      <h2 id="processing-heading" className="mt-3 mb-1 text-lg font-semibold">
        We&rsquo;re transcribing this hearing
      </h2>
      <p className="text-muted-foreground">{whatIsHappening(job.status)}</p>
      <p className="mt-2 text-sm text-muted-foreground">
        You can leave this page. The transcription carries on without it.
      </p>
      <Stages job={job} label="Transcription progress" />
    </section>
  );
}

/** The links of the failed state: the upload page is today's `/recording`, Help is `/help`. */
export const UPLOAD_AGAIN_HREF = RECORDING_HOME;
export const HELP_HREF = "/help";

/**
 * The only recording could not be transcribed (prototype 2484-2488): an alert with the API's
 * words, what can be done, and Upload again, Get help and Delete this recording.
 *
 * Left out until 2c (BD-workspace-10-3): "Your notes and the hearing details are safe", which is
 * true only when a hearing has notes and details of its own.
 */
export function FailedState({
  job,
  hearingId,
}: {
  job: TranscriptionJob;
  hearingId: string;
}) {
  const router = useRouter();
  const listHref = useHearingsListHref("recording");
  const uploadAgainHref = useUploadAgainHref();
  const deleteRecording = async () => {
    try {
      await deleteRecordingHearing(hearingId);
    } catch (err) {
      toast.error(
        err instanceof DeleteHearingFailed
          ? err.message
          : NOT_EVERY_RECORDING_DELETED
      );
      throw err;
    }
    toast.success("Recording deleted");
    const from = window.location.pathname;
    router.push(listHref);
    focusListHeadingWhenArrived(from);
  };

  return (
    <section
      aria-labelledby="failed-heading"
      data-slot="failed-state"
      className="rounded-lg border border-border p-6"
    >
      <Notice
        variant="red"
        title="We couldn’t transcribe this recording."
        className="mb-5"
      >
        {job.errorMessage ?? "An unknown error occurred."}
      </Notice>
      <h2 id="failed-heading" className="mb-2 text-lg font-semibold">
        What you can do
      </h2>
      <ul className="mb-5 list-disc space-y-1 pl-5 text-muted-foreground">
        <li>
          Upload the file again. If it was copied from a device, copy it again
          first.
        </li>
        <li>If you have an MP3 or M4A copy of the recording, use that.</li>
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild>
          <Link href={uploadAgainHref}>Upload again</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={HELP_HREF}>Get help</Link>
        </Button>
        <ConfirmDialog
          title="Delete this recording?"
          description="This deletes the failed upload. This cannot be undone."
          confirmLabel="Delete recording"
          destructive
          onConfirm={deleteRecording}
          trigger={
            <Button type="button" variant="danger">
              <Trash2 aria-hidden="true" />
              Delete this recording…
            </Button>
          }
        />
      </div>
    </section>
  );
}

/**
 * A hearing with no recording (prototype 2489-2493). Only reachable from 2c, when a hearing can
 * exist without one; built now so it is there. No "decided on the papers" variant: there is no
 * field for it. "and quote it in your decision" waits for DIAAT-545.
 */
export function NoRecordingState({ hearingId }: { hearingId?: string } = {}) {
  const generalHref = useUploadAgainHref();
  // A hearing entity (workspace-26): the recording is added to this hearing, as its first day.
  const addRecordingHref = hearingId
    ? hearingAddRecordingHref(hearingId)
    : generalHref;
  return (
    <div className="mx-auto max-w-3xl px-4 py-6" data-slot="transcript-tab">
      <div className="rounded-lg border border-border">
        <EmptyState
          icon={<AudioWaveform />}
          title="No recording for this hearing"
          description="Add the hearing recording to get a transcript with speakers and timestamps."
          action={
            <Button asChild>
              <Link href={addRecordingHref}>Add a recording</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}

function InFlightNotice({ day }: { day: HearingDay }) {
  const percent = useBarPercent(day);
  return (
    <Notice variant="blue">
      <b className="font-semibold">{dayName(day)} is being transcribed.</b>
      {/* Not read out: a figure that changes every second would keep the live region talking. */}
      {percent !== undefined && <span aria-hidden="true"> ({percent}%)</span>}{" "}
      You can keep working with the days below. We&rsquo;ll add it here when
      it&rsquo;s ready.
    </Notice>
  );
}

/**
 * A new day is being transcribed while others can be read (prototype 2517; D9: earlier days stay
 * readable, searchable and playable). One notice per day in flight, each its own `role="status"`.
 * Shown only while a day with a transcript, or one still to be loaded, is on the page.
 */
export function InFlightDays({
  days,
}: {
  days: readonly HearingDay[];
}): ReactNode {
  if (days.length === 0) return null;
  return (
    <div className="mb-3 space-y-2" data-slot="in-flight-days">
      {days.map((day) => (
        <InFlightNotice key={day.id} day={day} />
      ))}
    </div>
  );
}

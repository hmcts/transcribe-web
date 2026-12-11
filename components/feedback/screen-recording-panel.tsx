"use client";

import { Check, CircleDot, History, Trash2 } from "lucide-react";
import type React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  MAX_RECORDING_SECONDS,
  type RecordingProblem,
  type ScreenRecording,
} from "@/lib/feedback/screen-recorder";

/**
 * "Show us with a screen recording" in the feedback form (DIAAT-461): how to
 * record, or the recording made, with its preview. The preview is a <video>:
 * the security policy lets media, not images, come from a blob: address.
 */

export interface AttachedRecording extends ScreenRecording {
  /** The blob's object URL, for the preview; revoked when the recording goes. */
  url: string;
}

const ERROR_TEXT = "text-destructive dark:text-red-400";

export const RECORDING_PROBLEMS: Record<RecordingProblem, string> = {
  refused:
    "You didn't allow screen recording. You can try again, or send your feedback without it.",
  unsupported:
    "This browser can't record the screen. You can still send your feedback without a recording.",
  failed:
    "Your screen could not be recorded. You can try again, or send your feedback without it.",
};

export const NO_MICROPHONE =
  "We couldn't use your microphone, so this recording has no voice.";

/** Minutes and seconds: "0:48", "4:30". */
export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "6.2 MB", or kilobytes below a tenth of a megabyte. */
export function formatSize(bytes: number): string {
  if (bytes >= 100_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

export function voiceWords(withVoice: boolean): string {
  return withVoice ? "with your voice" : "no voice";
}

export function ScreenRecordingPanel({
  withVoice,
  onWithVoiceChange,
  recording,
  problem,
  starting,
  onRecord,
  onRemove,
  recordButtonRef,
  previewRef,
}: {
  withVoice: boolean;
  onWithVoiceChange: (withVoice: boolean) => void;
  recording: AttachedRecording | null;
  problem: RecordingProblem | null;
  starting: boolean;
  onRecord: () => void;
  onRemove: () => void;
  recordButtonRef: React.Ref<HTMLButtonElement>;
  previewRef: React.Ref<HTMLParagraphElement>;
}) {
  // Shown with a recording too: "Record again" can be refused or fail.
  const problemShown = problem && (
    <p role="alert" className={`text-sm ${ERROR_TEXT}`}>
      {RECORDING_PROBLEMS[problem]}
    </p>
  );
  return (
    <section
      aria-label="Screen recording"
      className="rounded-xl border border-dashed border-border bg-muted/40 p-4"
    >
      {recording ? (
        <div className="flex flex-col gap-3">
          <video
            src={recording.url}
            controls
            playsInline
            aria-label="Your screen recording"
            className="aspect-video w-full rounded-md border border-border bg-background"
          />
          <p
            ref={previewRef}
            tabIndex={-1}
            className="flex flex-wrap items-center gap-x-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Check
              className="size-4 text-green-700 dark:text-green-400"
              aria-hidden="true"
            />
            <span className="font-semibold">Recording attached</span>
            <span className="text-muted-foreground">
              · {formatDuration(recording.durationSeconds)} ·{" "}
              {voiceWords(recording.withVoice)} ·{" "}
              {formatSize(recording.blob.size)}
            </span>
          </p>
          {recording.voiceRefused && (
            <p className="text-sm text-muted-foreground">{NO_MICROPHONE}</p>
          )}
          {problemShown}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={onRecord}>
              <History
                className="size-4 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              Record again
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={onRemove}
              aria-label="Remove the recording"
            >
              <Trash2
                className="size-4 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-3">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-red-100 dark:bg-red-950/60"
          >
            <CircleDot className="size-5 text-red-600 dark:text-red-400" />
          </span>
          <div className="flex min-w-0 flex-col gap-3">
            <div>
              <h3 className="font-semibold">Show us with a screen recording</h3>
              <p className="text-sm text-muted-foreground">
                This window moves out of the way while you record. Go through
                what happened, then select <strong>Stop</strong>. Up to{" "}
                {MAX_RECORDING_SECONDS / 60} minutes.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Checkbox
                id="feedback-record-voice"
                checked={withVoice}
                onCheckedChange={(on) => onWithVoiceChange(on === true)}
                className="mt-0.5"
              />
              <Label htmlFor="feedback-record-voice" className="leading-snug">
                Record my voice too, so I can talk you through it
              </Label>
            </div>
            {problemShown}
            <div>
              {/* Not disabled while the browser asks: a disabled button loses focus, which would leave the dialog. */}
              <Button
                ref={recordButtonRef}
                type="button"
                variant="outline"
                onClick={onRecord}
                aria-disabled={starting || undefined}
                className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
              >
                <CircleDot
                  className="size-4 text-red-600 dark:text-red-400"
                  aria-hidden="true"
                />
                Record my screen
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Recordings can show case details. Only record what we need to see.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

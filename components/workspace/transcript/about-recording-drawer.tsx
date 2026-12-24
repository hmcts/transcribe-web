"use client";

import { Download, History, Pencil, Upload } from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { safeModelLabel } from "@/components/recording/jobs-table/job-metadata-popover";
import { Button } from "@/components/ui/button";
import { SheetBody, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useStartTranscriptExport } from "@/components/workspace/transcript/export-transcript";
import { RenameSpeakerDialog } from "@/components/workspace/transcript/rename-speaker-dialog";
import {
  type TranscriptHandle,
  useTranscriptHandle,
} from "@/components/workspace/transcript/transcript-handle";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { confidencePercent, formatTime } from "@/lib/recording/mock-data";
import { dayName } from "@/lib/recording/recording-label";
import type { HearingDay } from "@/lib/recording/types";
import { formatDuration } from "@/lib/recording/utils";
import {
  type DrawerSpeaker,
  drawerDay,
  passageCount,
  speakersOf,
} from "@/lib/workspace/about-recording";

const SECTION_HEADING = "text-[15.5px] font-semibold";
const KV_LIST =
  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-sm [&_dd]:text-right [&_dd]:font-medium [&_dd]:tabular-nums [&_dt]:text-muted-foreground";
const MUTED = "text-xs text-muted-foreground";

/**
 * The ring: the average word confidence as a share of a circle, with the number in the middle
 * and the same words as text, so the figure is never shown by the arc's colour or length alone
 * (AC-X11). `role="img"` names it for a screen reader, which would otherwise read the number
 * with nothing to say what it is.
 */
function ConfidenceRing({ percent }: { percent: number }) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const shown = Math.min(100, Math.max(0, percent));
  return (
    <span
      role="img"
      aria-label={`${percent}% average word confidence`}
      data-slot="confidence-ring"
      className="relative inline-flex size-14 shrink-0 items-center justify-center"
    >
      <svg
        viewBox="0 0 56 56"
        className="absolute inset-0 size-full -rotate-90"
        aria-hidden="true"
        focusable="false"
      >
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          strokeWidth="6"
          stroke="currentColor"
          className="text-[color:var(--bn-border,hsl(var(--border)))]"
        />
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          strokeWidth="6"
          strokeLinecap="butt"
          stroke="currentColor"
          strokeDasharray={`${(circumference * shown) / 100} ${circumference}`}
          className="text-[color:var(--bn-accent,hsl(var(--primary)))]"
        />
      </svg>
      <span aria-hidden="true" className="relative text-sm font-semibold">
        {percent}%
      </span>
    </span>
  );
}

/**
 * The baseline transcript upload (the live `uploadBaseline`, unchanged): a raw `.txt` body on
 * `POST /api/jobs/<day>/baseline`, queued with the page's other changes by the Transcript tab.
 */
function BaselineUpload({
  hasBaseline,
  onUpload,
}: {
  hasBaseline: boolean;
  onUpload: (file: File) => Promise<void>;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const chosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset at once so choosing the same file again still fires onChange.
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      await onUpload(file);
    } catch (err) {
      console.error("Failed to upload baseline transcript", err);
      setError("Failed to upload baseline transcript. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mt-3 space-y-2">
      <input
        ref={input}
        type="file"
        accept=".txt,text/plain"
        aria-label="Baseline transcript file input"
        className="hidden"
        onChange={chosen}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={uploading}
        onClick={() => input.current?.click()}
      >
        <Upload aria-hidden="true" />
        {uploading
          ? "Uploading…"
          : hasBaseline
            ? "Replace baseline transcript (.txt)"
            : "Upload baseline transcript (.txt)"}
      </Button>
      {error ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TranscriptAccuracySection({
  day,
  handle,
}: {
  day: HearingDay;
  handle: TranscriptHandle | null;
}) {
  const accuracy = day.accuracy;
  // A real word error rate needs a reference transcript made by a person, which only exists once
  // a section has been corrected. Until then the figure is the speech service's own confidence,
  // and is not called accuracy (the live panel's rule).
  const showWer =
    accuracy?.hasCorrections && accuracy.wordErrorRate !== undefined;
  const showBaselineWer =
    accuracy?.hasBaseline && accuracy.baselineWordErrorRate !== undefined;
  const model = safeModelLabel(day);

  return (
    <section aria-labelledby="about-accuracy" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 id="about-accuracy" className={SECTION_HEADING}>
          Transcript accuracy
        </h3>
        {accuracy ? (
          <ConfidenceRing percent={Math.round(accuracy.confidenceScore)} />
        ) : null}
      </div>
      {accuracy ? (
        <dl className={KV_LIST}>
          <dt>Average word confidence</dt>
          <dd>{Math.round(accuracy.confidenceScore)}%</dd>
          <dt>Words transcribed</dt>
          <dd>{accuracy.wordsTranscribed.toLocaleString()}</dd>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          There are no accuracy figures for this recording.
        </p>
      )}
      <p className={MUTED}>
        {showWer
          ? `Measured against clerk corrections (${Math.round(accuracy?.correctedPercent ?? 0)}% of segments reviewed).`
          : "Generated automatically. Not yet reviewed by a clerk."}{" "}
        It is not the official record of proceedings.
      </p>
      <details className="rounded-md border border-[color:var(--bn-border,hsl(var(--border)))] px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium">
          Technical details
        </summary>
        <dl className={`${KV_LIST} mt-3`}>
          <dt>Model</dt>
          <dd className="break-words">{model ?? "—"}</dd>
          <dt>Word error rate</dt>
          <dd>
            {showWer && accuracy?.wordErrorRate !== undefined
              ? `${accuracy.wordErrorRate.toFixed(1)}%`
              : "—"}
          </dd>
          {showBaselineWer && accuracy?.baselineWordErrorRate !== undefined ? (
            <>
              <dt>Baseline word error rate</dt>
              <dd>{accuracy.baselineWordErrorRate.toFixed(1)}%</dd>
            </>
          ) : null}
        </dl>
        {/* Two kinds of word error rate with one name: said apart whether or not both show. */}
        <p className={`${MUTED} mt-2`}>
          {showBaselineWer
            ? "The baseline rate is against your uploaded reference transcript, covering the whole transcript. It is independent of any corrections made here."
            : "Upload a reference transcript to measure accuracy against the whole transcription, independent of any corrections made here."}
        </p>
        {handle ? (
          <BaselineUpload
            hasBaseline={accuracy?.hasBaseline ?? false}
            onUpload={(file) => handle.uploadBaseline(day.id, file)}
          />
        ) : null}
      </details>
    </section>
  );
}

function SpeakerRow({
  speaker,
  day,
  severalDays,
  handle,
}: {
  speaker: DrawerSpeaker;
  day: HearingDay;
  severalDays: boolean;
  handle: TranscriptHandle | null;
}) {
  const [renaming, setRenaming] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  // The row takes the new name in place, so the button is still the one that opened the dialog:
  // focus goes back to it once the dialog has gone.
  useEffect(() => {
    if (renaming || !restoreFocus.current) return;
    restoreFocus.current = false;
    opener.current?.focus();
  }, [renaming]);
  return (
    <li className="flex items-center gap-2 py-1">
      <i
        aria-hidden="true"
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: speaker.color }}
      />
      <span className="min-w-0 grow break-words text-sm">{speaker.name}</span>
      {handle ? (
        <Button
          ref={opener}
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Rename ${speaker.name}`}
          aria-haspopup="dialog"
          onClick={() => setRenaming(true)}
        >
          <Pencil aria-hidden="true" />
        </Button>
      ) : null}
      {renaming && handle ? (
        <RenameSpeakerDialog
          speaker={speaker.name}
          dayName={severalDays ? dayName(day) : undefined}
          open
          onOpenChange={(open) => {
            if (!open) {
              restoreFocus.current = true;
              setRenaming(false);
            }
          }}
          onRename={(name) =>
            handle.renameSpeaker(day.id, speaker.segmentId, name)
          }
        />
      ) : null}
    </li>
  );
}

function WordsToCheckSection({
  day,
  handle,
  onJump,
}: {
  day: HearingDay;
  handle: TranscriptHandle | null;
  onJump: (jump: () => void) => void;
}) {
  const items = day.lowConfidenceSegments;
  if (!items) return null;
  const threshold = day.accuracy?.confidenceThreshold ?? 65;
  return (
    <section aria-labelledby="about-words" className="space-y-2">
      <h3 id="about-words" className={SECTION_HEADING}>
        Words to check{items.length ? ` (${items.length})` : ""}
      </h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No words to check.</p>
      ) : (
        <>
          <p className={MUTED}>
            {items.length} low-confidence or unresolved segments. Go to one to
            hear it and check the words.
          </p>
          <ul className="divide-y divide-[color:var(--bn-border,hsl(var(--border)))] rounded-md border border-[color:var(--bn-border,hsl(var(--border)))]">
            {items.map((item, index) => {
              const percent = confidencePercent(item.confidence);
              const time = formatTime(item.startTime);
              return (
                <li
                  // The API gives no id: a place in the day is what tells two apart.
                  key={`${item.speaker}-${item.startTime}-${index}`}
                  className="flex items-center justify-between gap-3 px-3 py-1.5"
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <i
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: item.speakerColor }}
                    />
                    <span className="break-words">{item.speaker}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {/* The figure and, below the threshold, the word "low": not colour alone. */}
                    <span className="text-xs font-medium tabular-nums">
                      {percent}%{percent < threshold ? " (low)" : ""}
                    </span>
                    {handle ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="font-mono tabular-nums"
                        aria-label={`${time}, ${item.speaker}, ${percent}% confidence. Go to this passage`}
                        onClick={() =>
                          onJump(() =>
                            handle.seekAndScrollToSegment(day, item.startTime)
                          )
                        }
                      >
                        {time}
                      </Button>
                    ) : (
                      <span className="font-mono text-sm tabular-nums">
                        {time}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * The body of the About this recording drawer (DIAAT-557, S-3.8, workspace-8): what the old side
 * panel and the recording's run details held, as one drawer. Transcript accuracy (with the
 * technical details and the baseline upload), Speakers, This recording, Words to check, and the
 * way on to History and Export.
 *
 * It is about the day the player is on (the Transcript tab publishes it); a hearing of several
 * days says which. It is rendered inside the drawer's `SheetContent`, which the host owns.
 *
 * `onJump` closes the drawer and then runs the jump: the drawer hides the transcript, and a jump
 * made behind it would not be seen.
 */
export function AboutRecordingContent({
  onOpenHistory,
  onExport,
  onJump,
}: {
  onOpenHistory: () => void;
  onExport: () => void;
  onJump: (jump: () => void) => void;
}) {
  const workspace = useWorkspace();
  const handle = useTranscriptHandle();
  const canExport = useStartTranscriptExport() !== undefined;
  const hearing = workspace?.hearing ?? null;
  const day = hearing ? drawerDay(hearing, handle?.activeDayId) : undefined;
  const severalDays = (hearing?.days.length ?? 0) > 1;

  return (
    <>
      <SheetHeader>
        <SheetTitle data-drawer-title tabIndex={-1}>
          About this recording
        </SheetTitle>
        {day && severalDays ? (
          <p className="text-sm text-muted-foreground">
            {dayName(day)}, the recording you are on
          </p>
        ) : null}
      </SheetHeader>
      <SheetBody className="space-y-6">
        {day ? (
          <>
            <TranscriptAccuracySection day={day} handle={handle} />
            <section aria-labelledby="about-speakers" className="space-y-1">
              <h3 id="about-speakers" className={SECTION_HEADING}>
                Speakers
              </h3>
              {speakersOf(day).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  There are no speakers to show yet.
                </p>
              ) : (
                <ul>
                  {speakersOf(day).map((speaker, index) => (
                    <SpeakerRow
                      // A position, not the name: the row keeps its button when it is renamed.
                      key={index}
                      speaker={speaker}
                      day={day}
                      severalDays={severalDays}
                      handle={handle}
                    />
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="about-recording" className="space-y-2">
              <h3 id="about-recording" className={SECTION_HEADING}>
                This recording
              </h3>
              <dl className={KV_LIST}>
                <dt>Audio length</dt>
                <dd>{formatDuration(day.audioDurationSeconds)}</dd>
                <dt>Transcription time</dt>
                <dd>{formatDuration(day.transcriptionDurationSeconds)}</dd>
                <dt>Passages</dt>
                <dd>
                  {day.segments
                    ? `${passageCount(day).toLocaleString()}${severalDays ? ` on ${dayName(day)}` : ""}`
                    : "—"}
                </dd>
              </dl>
            </section>
            <WordsToCheckSection day={day} handle={handle} onJump={onJump} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            There is no recording to show.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenHistory}
          >
            <History aria-hidden="true" />
            History
          </Button>
          {canExport ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onExport}
            >
              <Download aria-hidden="true" />
              Export transcript
            </Button>
          ) : null}
        </div>
      </SheetBody>
    </>
  );
}

"use client";

import { ChevronDown, Megaphone } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useFocusBackAfterFailure } from "@/hooks/use-focus-back-after-failure";
import {
  formatLength,
  type HeardLine,
  heardLines,
  runEnd,
  spokenLength,
  timesHeard,
} from "@/lib/recording/announcements";
import { formatTime } from "@/lib/recording/mock-data";
import type { TranscriptSegment } from "@/lib/recording/types";
import { cn } from "@/lib/recording/utils";

interface AnnouncementRowProps {
  // Consecutive announcement sections, in order: at least one.
  segments: TranscriptSegment[];
  onSeek?: (time: number) => void;
  // Says one time it was heard is speech. Omitted where the transcript
  // cannot be changed, which hides the control.
  onMarkSpeech?: (line: HeardLine) => Promise<void> | void;
  // Says the whole run is speech: the way out when the service is wrong about
  // all of it, without marking each time in turn.
  onMarkAllSpeech?: () => Promise<void> | void;
  // A mark is being saved somewhere on the page, perhaps one started from a
  // row this one has since replaced: none can be started until it is done.
  markPending?: boolean;
  // The audio position while it is playing inside this row.
  activeTime?: number;
}

/**
 * DIAAT-458: a run of automated announcements as one line of the transcript.
 * It stays where it happened, says how many times the message was heard and
 * for how long, and opens to each time it was heard, any of which can be
 * marked as speech.
 */
export function AnnouncementRow({
  segments,
  onSeek,
  onMarkSpeech,
  onMarkAllSpeech,
  markPending = false,
  activeTime,
}: AnnouncementRowProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = saving || markPending;
  const listId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);

  const first = segments[0];
  const lines = heardLines(segments);
  const times = timesHeard(segments);
  const length = runEnd(segments) - first.startTime;
  const byHand = lines.filter((line) => !line.known).length;
  const allByHand = byHand === lines.length;
  const wording = (lines.find((line) => line.known) ?? lines[0]).text;
  const label = allByHand
    ? "Marked as an announcement"
    : "Automated announcement";
  const someByHand = byHand > 0 && !allByHand;
  // Read out in full, since the line itself is cut short to fit and its dots
  // are punctuation for the eye.
  const spoken = [
    label,
    times > 1 && `${times} times`,
    someByHand && `${byHand} marked by hand`,
    `for ${spokenLength(length)}`,
  ]
    .filter(Boolean)
    .join(", ");
  const activeLine =
    activeTime === undefined
      ? -1
      : lines.findLastIndex((line) => line.startTime <= activeTime);

  const focusBack = useFocusBackAfterFailure(pending);
  const mark = async (
    send: () => Promise<void> | void,
    control: HTMLButtonElement
  ) => {
    setSaving(true);
    try {
      await send();
    } catch {
      // The page reports the failure.
      focusBack(control);
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    setOpen(false);
    toggleRef.current?.focus();
  };

  return (
    <div
      id={first.id}
      className={cn(
        "flex gap-4 py-2 bg-muted/40 border-b border-border last:border-b-0 transition-colors scroll-mt-20",
        // The edge alone says it is playing: on the tint a section gets, the
        // grey text here would fall under 4.5:1 in the light theme.
        activeTime !== undefined && "border-l-2 border-l-primary -ml-0.5 pl-0.5"
      )}
    >
      <div className="w-14 shrink-0 text-right">
        {onSeek ? (
          <button
            type="button"
            aria-label={`Play from ${formatTime(first.startTime)}`}
            className="min-h-6 text-xs font-mono text-primary hover:underline"
            onClick={() => onSeek(first.startTime)}
          >
            {formatTime(first.startTime)}
          </button>
        ) : (
          <span className="text-xs font-mono text-primary">
            {formatTime(first.startTime)}
          </span>
        )}
        <div className="text-xs text-muted-foreground" aria-hidden="true">
          {formatLength(length)}
        </div>
      </div>

      {/* A container, so the line can fold where the transcript column is
          narrow instead of pushing its end, and the controls there, out of
          sight. */}
      <div className="@container flex-1 min-w-0 pr-3">
        <button
          ref={toggleRef}
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${spoken}: “${wording}”`}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-7 w-full flex-wrap items-center gap-x-2 text-left text-sm text-muted-foreground hover:text-foreground @md:flex-nowrap"
        >
          <span className="flex min-w-0 items-center gap-2 font-medium @md:shrink-0">
            <Megaphone className="size-3.5 shrink-0" aria-hidden="true" />
            {label}
          </span>
          {times > 1 && <span className="shrink-0">· {times} times</span>}
          {someByHand && (
            <span className="shrink-0">· {byHand} marked by hand</span>
          )}
          <span className="order-last min-w-0 basis-full truncate pr-1 italic @md:order-none @md:basis-auto">
            “{wording}”
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "ml-auto size-4 shrink-0 transition-transform",
              open && "rotate-180"
            )}
          />
        </button>

        {open && (
          <div id={listId} className="mt-2">
            <ol aria-label="Each time it was heard">
              {lines.map((line, index) => (
                <li
                  key={`${line.segmentId}:${line.phraseIndex ?? 0}`}
                  aria-current={index === activeLine ? "true" : undefined}
                  className={cn(
                    "flex min-h-6 flex-wrap items-center gap-x-3 rounded px-1 text-sm text-muted-foreground",
                    index === activeLine && "bg-primary/10 text-foreground"
                  )}
                >
                  {onSeek ? (
                    <button
                      type="button"
                      aria-label={`Play from ${formatTime(line.startTime)}`}
                      className="min-h-6 w-12 shrink-0 text-right font-mono text-xs text-primary hover:underline"
                      onClick={() => onSeek(line.startTime)}
                    >
                      {formatTime(line.startTime)}
                    </button>
                  ) : (
                    <span className="w-12 shrink-0 text-right font-mono text-xs text-primary">
                      {formatTime(line.startTime)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 basis-40">{line.text}</span>
                  {!line.known && !allByHand && (
                    <span className="shrink-0 text-xs">Marked by hand</span>
                  )}
                  {onMarkSpeech && (
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={`Mark as speech: the announcement at ${formatTime(line.startTime)}`}
                      // Always shown, so the action can be found; plain until
                      // pointed at, so a long column of them stays quiet.
                      className="ml-auto min-h-6 shrink-0 text-xs hover:text-foreground hover:underline focus-visible:underline disabled:opacity-50"
                      onClick={(event) =>
                        mark(() => onMarkSpeech(line), event.currentTarget)
                      }
                    >
                      Mark as speech
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 px-1 text-xs text-muted-foreground">
              <button
                type="button"
                className="min-h-6 underline hover:text-foreground"
                onClick={close}
              >
                Hide
              </button>
              {onMarkAllSpeech && lines.length > 1 && (
                <button
                  type="button"
                  disabled={pending}
                  className="ml-auto min-h-6 underline hover:text-foreground disabled:opacity-50"
                  onClick={(event) => mark(onMarkAllSpeech, event.currentTarget)}
                >
                  Mark all {times} as speech
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

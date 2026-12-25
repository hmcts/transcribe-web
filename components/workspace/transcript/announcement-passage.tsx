"use client";

import { Play, Volume2 } from "lucide-react";
import {
  type AnnouncementRowProps,
  useAnnouncementRow,
} from "@/components/recording/transcript/announcement-row";
import { Button } from "@/components/ui/button";
import { formatLength, opening } from "@/lib/recording/announcements";
import { formatTime } from "@/lib/recording/mock-data";
import { cn } from "@/lib/recording/utils";

/**
 * A run of automated announcements as one line of the Transcript tab (DIAAT-458, 557).
 *
 * The live row's behaviour, through the same `useAnnouncementRow`: a run is one line, "Show each
 * time" opens each time it was heard with "Play from <time>" and (with the API flag
 * `transcript_announcements`, which is the page's `onMarkSpeech`) "Mark as speech", and "Mark all N
 * as speech" marks the run. With the flag off the page does not make these rows at all: the
 * repeats are ordinary passages, as live. Only the draw differs from the legacy row.
 *
 * The prototype's "while waiting to start" is left out: the API's known wording is only ever
 * a guess at that (`stt/announcements.py`), and a run marked by hand can be anything (D39).
 * "Left out of the accuracy figures" is true of both (`stt/accuracy.py` drops `kind ==
 * announcement`).
 */
export function AnnouncementPassage(props: AnnouncementRowProps) {
  const { onSeek, activeTime } = props;
  const {
    first,
    start,
    length,
    lines,
    times,
    byHand,
    allByHand,
    someByHand,
    wording,
    label,
    spoken,
    activeLine,
    open,
    setOpen,
    pending,
    listId,
    toggleRef,
    mark,
    onMarkSpeech,
    onMarkAllSpeech,
  } = useAnnouncementRow(props);

  const facts = [
    times > 1 && `heard ${times} times`,
    someByHand && `${byHand} marked by hand`,
    "left out of the accuracy figures",
  ].filter(Boolean);
  const toggleName = `${open ? "Hide" : "Show"} each time`;

  return (
    <div
      id={first.id}
      data-announcement-row=""
      className={cn(
        "my-0.5 flex scroll-mt-20 gap-3 rounded-lg bg-muted px-3 py-2.5 text-[13px] text-foreground",
        // Up to 760 px the time sits above the line (S-3.13), as on a passage.
        "max-[761px]:flex-col max-[761px]:gap-1",
        // The edge says it is playing, not the tint alone.
        activeTime !== undefined && "border-l-2 border-l-primary"
      )}
    >
      <div className="w-14 shrink-0 text-right max-[761px]:flex max-[761px]:w-auto max-[761px]:items-baseline max-[761px]:gap-2 max-[761px]:text-left">
        {onSeek ? (
          <button
            type="button"
            aria-label={`Play from ${formatTime(start)}`}
            className="min-h-6 rounded-sm text-xs font-mono text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onSeek(start)}
          >
            {formatTime(start)}
          </button>
        ) : (
          <span className="text-xs font-mono text-primary">
            {formatTime(start)}
          </span>
        )}
        <div className="text-xs text-muted-foreground" aria-hidden="true">
          {formatLength(length)}
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <Volume2 aria-hidden="true" className="size-4 shrink-0" />
          <p className="min-w-0 flex-1 basis-56 wrap-anywhere">
            <b className="font-semibold">{label}</b>
            {facts.map((fact) => (
              <span key={String(fact)}> · {fact}</span>
            ))}
            {/* What was said: the line is the only place a run marked by hand shows it. */}
            <span className="ml-2 italic text-muted-foreground">
              “{opening(wording)}”
            </span>
          </p>
          <Button
            ref={toggleRef}
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={open}
            aria-controls={listId}
            // Starts with what shows, and says which line it is: there can be several in a day.
            aria-label={`${toggleName}: ${spoken}: “${opening(wording)}”`}
            onClick={() => setOpen((value) => !value)}
          >
            {toggleName}
          </Button>
        </div>

        {open && (
          <div
            id={listId}
            className="mt-2 rounded-lg border border-border bg-card px-3.5 py-2.5"
          >
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari leaves a list out for VoiceOver once its markers are styled away, as Tailwind's reset does */}
            <ol role="list" aria-label="Each time it was heard">
              {lines.map((line, index) => (
                <li
                  key={`${line.segmentId}:${line.phraseIndex ?? 0}`}
                  aria-current={index === activeLine ? "true" : undefined}
                  className={cn(
                    "flex min-h-8 flex-wrap items-center gap-x-3 border-t border-border border-l-2 border-l-transparent px-1 first:border-t-0",
                    index === activeLine && "border-l-primary bg-primary/10"
                  )}
                >
                  {onSeek ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onSeek(line.startTime)}
                    >
                      <Play aria-hidden="true" />
                      Play from {formatTime(line.startTime)}
                    </Button>
                  ) : (
                    <span className="font-mono text-xs">
                      {formatTime(line.startTime)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 basis-40">{line.text}</span>
                  {!line.known && !allByHand && (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      Marked by hand
                    </span>
                  )}
                  {onMarkSpeech && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      aria-label={`Mark as speech: the announcement at ${formatTime(line.startTime)}`}
                      className="ml-auto"
                      onClick={(event) =>
                        mark(() => onMarkSpeech(line), event.currentTarget)
                      }
                    >
                      Mark as speech
                    </Button>
                  )}
                </li>
              ))}
            </ol>
            {onMarkAllSpeech && lines.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                disabled={pending}
                onClick={(event) => mark(onMarkAllSpeech, event.currentTarget)}
              >
                Mark all {times} as speech
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

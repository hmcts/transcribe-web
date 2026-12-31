"use client";

import { ArrowRight, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  type QuotesValue,
  useQuotes,
} from "@/components/workspace/decision/use-quotes";
import { QuoteButton } from "@/components/workspace/transcript/quote-button";
import { useWorkspace } from "@/components/workspace/workspace-context";
import type { AskSource } from "@/lib/ask/answer";
import { whenSaid } from "@/lib/ask/citations";
import { CHECK_WORDS, WORDS_TO_CHECK } from "@/lib/ask/copy";
import { dayName } from "@/lib/recording/recording-label";
import { colorForSpeaker } from "@/lib/recording/speaker-color";
import { cn } from "@/lib/utils";

interface AskSourcesProps {
  sources: AskSource[];
  severalDays: boolean;
  noteWordsToCheck: boolean;
  shownPlace: number | null;
  onShowPassage: (place: number, source: AskSource, play: boolean) => void;
}

export function AskSources({
  sources,
  severalDays,
  noteWordsToCheck,
  shownPlace,
  onShowPassage,
}: AskSourcesProps) {
  const count = sources.length;
  // Quote (DIAAT-545 AC 7.1.1, "Quote on a source in Ask"): the Transcript tab's own button, so the
  // two say the same and stay in step. It draws nothing where a quote can't be made (no quotes
  // provider: outside a hearing workspace, no template, no Decision tab).
  const workspace = useWorkspace();
  const days = workspace?.hearing?.days ?? [];
  const loadedDays = workspace?.state?.loadedDayIds;
  const quotes = useQuotes();
  return (
    <div className="mt-4">
      <h4 className="text-sm font-semibold">
        {count} {count === 1 ? "source" : "sources"}
      </h4>
      {noteWordsToCheck && sources.some((source) => source.checkWords) && (
        <p className="mt-1 text-xs text-muted-foreground">{WORDS_TO_CHECK}</p>
      )}
      <ol className="mt-2 space-y-2">
        {sources.map((source, place) => {
          const when = whenSaid(source, severalDays);
          const number = place + 1;
          return (
            <li
              key={source.n}
              aria-current={shownPlace === place ? "true" : undefined}
              className={cn(
                "rounded-md border border-border p-3 text-sm",
                shownPlace === place && "border-primary bg-primary/5"
              )}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-xs font-semibold text-muted-foreground">
                  <span className="sr-only">Source</span> {number}
                </span>
                <span
                  aria-hidden="true"
                  className="inline-block size-3 shrink-0 rounded-sm"
                  style={{ backgroundColor: colorForSpeaker(source.speaker) }}
                />
                <span className="font-semibold wrap-anywhere">
                  {source.speaker}
                </span>
                <span className="text-muted-foreground">{when}</span>
                {source.checkWords && (
                  <span className="rounded bg-orange-100 px-1.5 py-0.5 text-xs font-semibold text-orange-800 dark:bg-orange-400/15 dark:text-orange-300">
                    {CHECK_WORDS}
                  </span>
                )}
              </div>
              <blockquote className="mt-1 wrap-anywhere">
                &ldquo;{source.text}&rdquo;
              </blockquote>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`Play from ${when} (source ${number})`}
                  onClick={() => onShowPassage(place, source, true)}
                >
                  <Play aria-hidden="true" className="size-3.5" />
                  Play
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`Go to passage at ${when} (source ${number})`}
                  onClick={() => onShowPassage(place, source, false)}
                >
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                  Go to passage
                </Button>
                {/* Only a passage of a recording the hearing still has: a deleted one can't be quoted. */}
                {quotable(days, source, quotes, loadedDays) ? (
                  <QuoteButton
                    jobId={source.dayId}
                    segmentId={source.segmentId}
                    time={source.startTime}
                    dayLabel={dayLabelOf(days, source.dayId, severalDays)}
                  />
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** "Day 2" on a hearing of several days, as the Transcript tab names the day; none on one day. */
function dayLabelOf(
  days: readonly (Parameters<typeof dayName>[0] & { id: string })[],
  dayId: string,
  severalDays: boolean
): string | undefined {
  if (!severalDays) return undefined;
  const day = days.find((d) => d.id === dayId);
  return day ? dayName(day) : undefined;
}

/**
 * Quote is offered on a source of a recording the hearing still has, and, once that recording's
 * transcript is loaded, of a passage it still has (one merged away can't be quoted). A passage
 * already quoted keeps its button, so the quote can be taken out.
 */
function quotable(
  days: readonly { id: string; segments?: readonly { id: string }[] }[],
  source: AskSource,
  quotes: QuotesValue | null,
  loadedDays: ReadonlySet<string> | undefined
): boolean {
  const day = days.find((d) => d.id === source.dayId);
  if (!day) return false;
  if (quotes?.isQuoted(source.dayId, source.segmentId)) return true;
  // Not loaded yet: the passage is taken to be there (the server says if it is not). Loaded, with no
  // passages at all (an empty transcript) or without this one: it can't be quoted.
  if (!loadedDays?.has(day.id) && !day.segments?.length) return true;
  return (day.segments ?? []).some((s) => s.id === source.segmentId);
}

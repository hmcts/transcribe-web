"use client";

import { ArrowRight, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AskSource } from "@/lib/ask/answer";
import { whenSaid } from "@/lib/ask/citations";
import { colorForSpeaker } from "@/lib/recording/speaker-color";
import { cn } from "@/lib/utils";

interface AskSourcesProps {
  sources: AskSource[];
  severalDays: boolean;
  /** Whether to say, above the list, that some have words to check: not for an answer for the judge to decide. */
  noteWordsToCheck: boolean;
  /** The place in the list of the source last shown on the page, if it's one of these. */
  shownPlace: number | null;
  onShowPassage: (place: number, source: AskSource, play: boolean) => void;
}

/**
 * The passages a complete answer cites (DIAAT-534), numbered as the answer
 * cites them, each to play or to go to on the page.
 */
export function AskSources({
  sources,
  severalDays,
  noteWordsToCheck,
  shownPlace,
  onShowPassage,
}: AskSourcesProps) {
  const count = sources.length;
  return (
    <div className="mt-4">
      <h4 className="text-sm font-semibold">
        {count} {count === 1 ? "source" : "sources"}
      </h4>
      {noteWordsToCheck && sources.some((source) => source.checkWords) && (
        <p className="mt-1 text-xs text-muted-foreground">
          Some sources have words we weren't sure about. Listen before you rely
          on them.
        </p>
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
                    Check words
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
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

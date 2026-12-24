"use client";

import { Check, ChevronLeft, ChevronRight, Info } from "lucide-react";
import type { ComponentProps } from "react";
import { useEffect, useRef, useState } from "react";
import { NeedsReviewPanel } from "@/components/recording/transcript/needs-review-panel";
import { Button } from "@/components/ui/button";
import { useWorkspaceExtras } from "@/components/workspace/extras-context";
import { ExportTranscriptButton } from "@/components/workspace/transcript/export-transcript";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  focusedWordIndex,
  indexAfterWord,
  stepWordIndex,
  wordsToCheckIn,
} from "@/lib/recording/words-to-check";
import { scrollBehavior } from "@/lib/scroll-behavior";

/**
 * The words to check, as a list with a jump on each (DIAAT-557): the live `NeedsReviewPanel`, still
 * in the tab's side panel. workspace-8 moves it into the About drawer.
 */
export function WordsToCheckList(
  props: ComponentProps<typeof NeedsReviewPanel>
) {
  return <NeedsReviewPanel {...props} />;
}

interface WordsToCheckToolbarProps {
  /** Words still to check in the days shown and loaded. */
  count: number;
  /**
   * Every day shown has its transcript here. When one has not, a count of none cannot say that
   * all are checked, and a count says which days it covers.
   */
  complete: boolean;
}

/**
 * The toolbar above the transcript (DIAAT-557): how many words are still to check, buttons to go
 * to the previous and the next, and the button that opens "About this recording" (when the
 * workspace can open it, workspace-8). The buttons wrap round at either end and take focus and
 * the page to the word. At none, a badge says "All words checked".
 *
 * The words are the underlined runs on the page, found where the buttons are used, so a button
 * always goes to what the reader sees underlined.
 */
export function WordsToCheckToolbar({
  count,
  complete,
}: WordsToCheckToolbarProps) {
  // The About drawer belongs to the workspace (workspace-8); a tab may still supply its own.
  const extras = useWorkspaceExtras();
  const openAbout = useWorkspace()?.openAbout ?? extras.openAbout;
  const rootRef = useRef<HTMLDivElement>(null);
  // The last word gone to: where the buttons carry on from when focus has left it.
  const lastWord = useRef<HTMLElement | null>(null);
  // Where it was in the list, for when it has left the page.
  const lastIndex = useRef(0);
  const [status, setStatus] = useState("");

  // Pressing a button takes focus off the word the reader was at, so the last word to hold it is
  // kept: Next then carries on from there, not from the top.
  useEffect(() => {
    const page = rootRef.current?.closest('[data-slot="transcript-tab"]');
    if (!page) return;
    const remember = (event: Event) => {
      const word = (event.target as Element | null)?.closest<HTMLElement>(
        "[data-low-confidence]"
      );
      if (!word) return;
      lastWord.current = word;
      lastIndex.current = Math.max(wordsToCheckIn(page).indexOf(word), 0);
    };
    page.addEventListener("focusin", remember);
    return () => page.removeEventListener("focusin", remember);
  }, []);

  const go = (direction: 1 | -1) => {
    const page = rootRef.current?.closest('[data-slot="transcript-tab"]');
    if (!page) return;
    const words = wordsToCheckIn(page);
    let current = focusedWordIndex(words, document.activeElement);
    if (current < 0 && lastWord.current) {
      current = words.indexOf(lastWord.current);
      if (current < 0) {
        // The word has gone (corrected, accepted, its day collapsed): carry on from where it was,
        // so Next goes to the word that now follows it and Previous to the one before.
        const at = indexAfterWord(words, lastWord.current, lastIndex.current);
        current = direction === 1 ? at - 1 : at;
      }
    }
    const place = stepWordIndex(words.length, current, direction);
    if (place === null) {
      setStatus("No words to check are shown.");
      return;
    }
    const word = words[place];
    lastWord.current = word;
    lastIndex.current = place;
    // Page padding keeps it clear of the sticky player; the middle of the window is where it is
    // easiest to read in its sentence.
    word.scrollIntoView({
      block: "center",
      behavior: scrollBehavior(),
    });
    if (!word.hasAttribute("tabindex")) word.setAttribute("tabindex", "-1");
    word.focus({ preventScroll: true });
    setStatus(`Word ${place + 1} of ${words.length} to check.`);
  };

  return (
    <div
      ref={rootRef}
      data-slot="words-to-check"
      className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1"
    >
      {count > 0 ? (
        <>
          {/* The dotted underline matches the marking in the transcript; the whole text is read. */}
          <span className="text-sm text-muted-foreground">
            <span className="underline decoration-dotted decoration-2 underline-offset-4">
              {count} {count === 1 ? "word" : "words"}
            </span>{" "}
            to check{complete ? "" : " in the days opened"}
          </span>
          <Button
            type="button"
            variant="ghost"
            className="size-8"
            aria-label="Previous word to check"
            onClick={() => go(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="size-8"
            aria-label="Next word to check"
            onClick={() => go(1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </>
      ) : complete ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-700 bg-emerald-50 px-2 py-0.5 text-sm font-medium text-emerald-900 dark:border-emerald-400 dark:bg-emerald-950 dark:text-emerald-100">
          <Check className="size-4" aria-hidden="true" />
          All words checked
        </span>
      ) : (
        <span className="text-sm text-muted-foreground">
          No words to check in the days opened.
        </span>
      )}
      {openAbout && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 gap-1 px-2 text-sm"
          onClick={openAbout}
        >
          <Info aria-hidden="true" />
          About this recording
        </Button>
      )}
      <ExportTranscriptButton />
      {/* aria-live, not role="status": the tab's own status line is the one region with that role
          outside the search strip (the live suites find it so). */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {status}
      </p>
    </div>
  );
}

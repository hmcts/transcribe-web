"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Badge } from "@/components/ui/badge";
import { usePlayMoment } from "@/components/workspace/transcript/play-moment";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { removeQuote } from "@/lib/decision/api";
import { useDecisionAutosave } from "@/lib/decision/autosave-context";
import { DecisionError } from "@/lib/decision/errors";
import {
  playButtonName,
  playingMessage,
  QUOTE_ISSUED,
  QUOTE_PLAY_UNSAVED,
  QUOTE_REMOVE_FAILED,
  QUOTE_REMOVE_UNSAVED,
  QUOTE_WORDS_TO_CHECK,
  quoteButtonText,
  quoteListName,
  quoteTimeLabel,
  removedMessage,
} from "@/lib/decision/quotes";
import type { DecisionDocument, Quote } from "@/lib/decision/types";
import { formatHearingDate } from "@/lib/recording/hearing-date";
import { dayName } from "@/lib/recording/recording-label";
import { toast } from "@/lib/toast";
import { tabHref } from "@/lib/workspace/tabs";

// DIAAT-545 (decision-20, DA-15, DA-18; prototype 2013, 2666-2672, 400, 968-969): the controls of a
// box's quotes. The quoted words are paragraphs of the box's one textbox, so they are edited like any
// other text; buttons cannot live inside a textbox (axe `nested-interactive`), so each quote's time
// button, "Words to check" badge and Remove are a list under it. The list is screen only: it is
// hidden when printed and is not in the Word file (the file prints "<speaker> said: “<text>”").

/** The id of the Decision tab's heading, where focus goes when nothing else on the page can take it. */
export const DECISION_HEADING_ID = "workspace-decision-heading";

const REMOVE_SELECTOR = '[data-slot="quote-remove"]';

/**
 * The time as a name says it, with the day on a hearing of several days. Until the hearing has
 * loaded (or where it is not known) the quotes themselves say whether there are several days: the
 * day is then the quote's own hearing date, so a name does not change when the hearing arrives.
 */
function useDayLabel(
  allQuotes: readonly Quote[]
): (quote: Quote) => string | undefined {
  const days = useWorkspace()?.hearing?.days ?? [];
  const several =
    days.length > 1 ||
    (days.length === 0 &&
      new Set(allQuotes.map((quote) => quote.recording_id)).size > 1);
  return (quote) => {
    if (!several) return undefined;
    const day = days.find((d) => d.id === quote.recording_id);
    if (day) return dayName(day);
    // The recording of that day has been deleted, or the hearing has not loaded yet: the quote
    // still says when it was heard.
    return quote.day ? formatHearingDate(quote.day) : undefined;
  };
}

/** Where focus goes once the quote that had it is gone: the next Remove, else the previous, the box, the heading. */
function focusAfterRemoval(at: number, tag: string) {
  const rest = Array.from(
    document.querySelectorAll<HTMLElement>(REMOVE_SELECTOR)
  );
  const next = rest[Math.min(at, rest.length - 1)];
  if (next) {
    next.focus();
    return;
  }
  const box = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-slot="decision-block"] [role="textbox"][contenteditable="true"]'
    )
  ).find(
    (el) =>
      el.closest('[data-slot="decision-block"]')?.getAttribute("data-tag") ===
      tag
  );
  (box ?? document.getElementById(DECISION_HEADING_ID))?.focus();
}

export interface QuoteListProps {
  hearingId: string;
  /** The box the quotes are in. */
  tag: string;
  label: string;
  quotes: readonly Quote[];
  /** Every quote of the decision: whether it spans several days tells how to name a time. */
  allQuotes?: readonly Quote[];
  /** False for an issued decision and an older version: Remove is absent (DA-13). */
  removable: boolean;
  /** Takes the document a removal answers with (`useDecision().apply`). */
  apply: (document: DecisionDocument) => void;
}

/**
 * A `ul` named "Quotes in “<section>”": one `li` per quote, in the order quoted, with the time button
 * that plays the recording, a "Words to check" badge where the passage has any, and Remove.
 */
export function QuoteList({
  hearingId,
  tag,
  label,
  quotes,
  allQuotes,
  removable,
  apply,
}: QuoteListProps) {
  const router = useRouter();
  const moments = usePlayMoment();
  const autosave = useDecisionAutosave();
  const dayLabelOf = useDayLabel(allQuotes ?? quotes);
  const failureId = useId();
  const [failure, setFailure] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const busy = useRef(false);

  if (quotes.length === 0) return null;

  const play = async (quote: Quote, timeLabel: string) => {
    if (!moments) return;
    setFailure(null);
    // Words typed here are saved before the tab is left; if they cannot be, the page says so and stays.
    if (autosave && !(await autosave.flush())) {
      setFailure(QUOTE_PLAY_UNSAVED);
      return;
    }
    moments.request({
      jobId: quote.recording_id,
      time: quote.start_time,
      announce: playingMessage(quote.speaker, timeLabel),
    });
    router.push(tabHref(hearingId, "transcript"));
  };

  const remove = async (
    quote: Quote,
    timeLabel: string,
    button: HTMLElement
  ) => {
    if (busy.current) return;
    busy.current = true;
    setRemoving(quote.id);
    setFailure(null);
    try {
      // What the judge has typed in the box is saved first: the server takes the quote's paragraph
      // out of the text as it then is (an edited paragraph makes the removal a version).
      if (autosave && !(await autosave.flush())) {
        setFailure(QUOTE_REMOVE_UNSAVED);
        return;
      }
      const at = Array.from(
        document.querySelectorAll<HTMLElement>(REMOVE_SELECTOR)
      ).indexOf(button);
      const next = await removeQuote(hearingId, quote.id);
      // The list has changed on the page before focus is placed.
      flushSync(() => apply(next));
      focusAfterRemoval(at, tag);
      toast.success(removedMessage(timeLabel));
    } catch (caught) {
      if (
        caught instanceof DecisionError &&
        caught.code === "decision_issued"
      ) {
        setFailure(QUOTE_ISSUED);
      } else {
        setFailure(QUOTE_REMOVE_FAILED);
      }
      // A refusal that says the decision is not as the page held it carries it as it is now.
      if (caught instanceof DecisionError && caught.document) {
        apply(caught.document);
      }
    } finally {
      busy.current = false;
      setRemoving(null);
    }
  };

  return (
    <div className="decision-quotes-wrap" data-slot="decision-quotes">
      <ul
        aria-label={quoteListName(label)}
        aria-describedby={failure ? failureId : undefined}
        className="decision-quotes"
      >
        {quotes.map((quote) => {
          const dayLabel = dayLabelOf(quote);
          const timeLabel = quoteTimeLabel(quote.start_time, dayLabel);
          return (
            <li key={quote.id} data-quote-id={quote.id}>
              {moments ? (
                <button
                  type="button"
                  className="decision-cite"
                  data-slot="quote-play"
                  aria-label={playButtonName(quote.start_time, dayLabel)}
                  onClick={() => void play(quote, timeLabel)}
                >
                  {quoteButtonText(quote.start_time, dayLabel)}
                </button>
              ) : (
                <span className="decision-cite-text">
                  {quoteButtonText(quote.start_time, dayLabel)}
                </span>
              )}
              {quote.unconfirmed_words ? (
                <Badge
                  as="span"
                  variant="amber"
                  className="border-[color:var(--bn-warning,#a35a05)] py-0 text-[11px]"
                  data-slot="quote-words-to-check"
                >
                  {QUOTE_WORDS_TO_CHECK}
                </Badge>
              ) : null}
              {removable ? (
                <button
                  type="button"
                  className="decision-cite-x"
                  data-slot="quote-remove"
                  aria-disabled={removing === quote.id ? "true" : undefined}
                  onClick={(event) =>
                    void remove(quote, timeLabel, event.currentTarget)
                  }
                >
                  Remove{" "}
                  <span className="sr-only">the quote at {timeLabel}</span>
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {/* A failure stays until the next press: a status on the page, not a toast (D24). */}
      <p
        id={failureId}
        role="status"
        className={failure ? "decision-quotes-failure" : "sr-only"}
      >
        {failure}
      </p>
    </div>
  );
}

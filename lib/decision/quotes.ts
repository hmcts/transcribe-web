import { formatTime } from "@/lib/recording/mock-data";
import type { DecisionDocument, Quote } from "./types";

// DIAAT-545, DA-15: what the transcript's Quote button needs to know about the decision. Pure
// functions: the button, the badge and the provider (`components/workspace/decision/use-quotes.tsx`)
// all read the decision document through them.

/** The box a new quote goes under, as the server chooses it (`quote_target` of `decision_preview.py`). */
export interface QuoteSection {
  tag: string;
  label: string;
}

/** The labels (compared in lower case, trimmed) the server treats as "the evidence" box. */
const EVIDENCE_LABELS = new Set(["evidence", "the evidence"]);

/**
 * The dictated box a new quote goes under (DA-15): the box tagged or labelled "Evidence" (any
 * case), else the first dictated box; `null` when the template has no dictated box at all, so
 * there is nowhere to put a quote and the button is not offered. The boxes are in template order
 * (`source.section_index` for a dictated box is its place among the dictated boxes; the order of
 * the record is the fallback). The judge is told which box it was in the toast.
 */
export function quoteTarget(
  document: Pick<DecisionDocument, "blocks">
): QuoteSection | null {
  const dictated = Object.values(document.blocks)
    .filter((block) => block.kind === "dictated")
    .map((block, order) => ({ block, order }))
    .sort(
      (a, b) =>
        (a.block.source.section_index ?? a.order) -
          (b.block.source.section_index ?? b.order) || a.order - b.order
    )
    .map(({ block }) => block);
  const found =
    dictated.find((block) => block.tag.trim().toLowerCase() === "evidence") ??
    dictated.find((block) =>
      EVIDENCE_LABELS.has(block.label.trim().toLowerCase())
    ) ??
    dictated[0];
  return found ? { tag: found.tag, label: found.label } : null;
}

/** The stored quote of a passage, if there is one. A passage is a job (the day) and a segment id. */
export function findQuote(
  quotes: readonly Quote[],
  jobId: string,
  segmentId: string
): Quote | undefined {
  return quotes.find(
    (quote) => quote.recording_id === jobId && quote.segment_id === segmentId
  );
}

export function isQuoted(
  quotes: readonly Quote[],
  jobId: string,
  segmentId: string
): boolean {
  return findQuote(quotes, jobId, segmentId) !== undefined;
}

/**
 * The time as a name says it: "13:49", or "day 2, 13:49" on a hearing of several days, where every
 * day has passages at the same times (AC-X6; the Day name is the transcript's own, "Day 2").
 */
export function quoteTimeLabel(seconds: number, dayLabel?: string): string {
  const time = formatTime(seconds);
  if (!dayLabel) return time;
  return `${dayLabel.charAt(0).toLowerCase()}${dayLabel.slice(1)}, ${time}`;
}

/** The key one passage is known by on the page (a segment id is only unique within its job). */
export function passageKey(jobId: string, segmentId: string): string {
  return `${jobId}:${segmentId}`;
}

// The words of the entry points. D24: the page's own record of each is the button's state and the
// badge; the toast says the same.
// TODO(content): the content designer owns the final wording.

export const QUOTE_ISSUED =
  "This decision has been issued. Make a new version to add quotes.";
export const QUOTE_NO_TARGET =
  "This decision has no dictated section to quote into.";
export const QUOTE_ADD_FAILED = "The quote couldn't be added. Try again.";
export const QUOTE_REMOVE_FAILED =
  "The quote couldn't be taken out. Try again.";
export const QUOTE_CHECK_WORDS =
  "Check the words in this passage before you rely on it.";

export function quotedMessage(
  sectionLabel: string,
  timeLabel: string,
  unconfirmedWords: boolean
): string {
  const base = `Quoted in the decision under “${sectionLabel}”, with a link to ${timeLabel}.`;
  return unconfirmedWords ? `${base} ${QUOTE_CHECK_WORDS}` : base;
}

export function unquotedMessage(timeLabel: string): string {
  return `Quote at ${timeLabel} taken out of the decision.`;
}

// DIAAT-545 (decision-20): how a quote shows inside the decision. TODO(content): the content designer
// owns the final wording of the sentences below.

/** The quote's time as the time button shows it: "13:49", or "Day 2 · 13:49" on a hearing of several days. */
export function quoteButtonText(seconds: number, dayLabel?: string): string {
  const time = formatTime(seconds);
  return dayLabel ? `${dayLabel} · ${time}` : time;
}

/**
 * The time button's accessible name (DIAAT-545 AC 7.1.2): "Play the recording at 13:49", or "Play
 * the recording at Day 2 · 13:49" on several days. It ends with exactly the text the button shows,
 * so a person who speaks the visible text still reaches the button (WCAG 2.5.3 Label in Name).
 */
export function playButtonName(seconds: number, dayLabel?: string): string {
  return `Play the recording at ${quoteButtonText(seconds, dayLabel)}`;
}

/** What is read out when the time button has taken the judge to the Transcript tab and started the audio. */
export function playingMessage(speaker: string, timeLabel: string): string {
  return `Playing ${speaker} at ${timeLabel}`;
}

export function removedMessage(timeLabel: string): string {
  return `Quote at ${timeLabel} removed. You can quote it again from the transcript.`;
}

/** The list of a box's quotes is named by the box. */
export function quoteListName(sectionLabel: string): string {
  return `Quotes in “${sectionLabel}”`;
}

/** Said under the list when the judge's typing could not be saved before the time button left the tab. TODO(content): wording. */
export const QUOTE_PLAY_UNSAVED =
  "Your changes to this section haven't been saved yet, so the recording was not opened. Try again once they are saved.";

export const QUOTE_WORDS_TO_CHECK = "Words to check";

/** Words the judge typed in the decision are saved before a quote is added from the transcript or Ask. TODO(content): wording. */
export const QUOTE_ADD_UNSAVED =
  "Your changes to the decision haven't been saved yet, so the quote was not added. Try again once they are saved.";

/** Words the judge typed in the box are saved first, so the removal cannot meet them as a conflict. */
export const QUOTE_REMOVE_UNSAVED =
  "Your changes to this section haven't been saved yet, so the quote was not removed. Try again once they are saved.";

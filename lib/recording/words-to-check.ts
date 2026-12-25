import { isAnnouncement } from "./announcements";
import { buildRuns } from "./display-runs";
import type { TranscriptSegment } from "./types";
import { alignWordsToDisplayTokens } from "./word-alignment";

/**
 * The words to check (DIAAT-557): the dotted-underline runs a transcript shows, counted and
 * stepped through. The count is worked out with the pipeline the passage row draws with
 * (`alignWordsToDisplayTokens` and `buildRuns`), so it is exactly the number of underlined runs
 * on the page: a word that was corrected, a passage rewritten as a whole or one accepted as it
 * is no longer counts.
 */

/**
 * Kept in step with `LOW_CONFIDENCE_THRESHOLD` in `transcript-segment.tsx` (a 0-1 ratio), which is
 * what a passage uses when its day has no threshold of its own.
 * TODO(workspace-7): move the constant to a small lib file both import (lib should not import a
 * component); transcript-segment.tsx is workspace-7's to edit (BD-workspace-6-15).
 */
export { LOW_CONFIDENCE_THRESHOLD as DEFAULT_WORD_THRESHOLD } from "@/components/recording/transcript/transcript-segment";

const countsByDay = new WeakMap<
  TranscriptSegment[],
  { threshold: number; count: number }
>();

function countInSegment(segment: TranscriptSegment, threshold: number) {
  if (isAnnouncement(segment)) return 0;
  if (segment.correctedText !== undefined || segment.accepted) return 0;
  const words = segment.words;
  // A shown token's confidence is the mean of its words, so a run can only exist where a word is
  // below the threshold: a quick way out for the many passages that have none.
  if (!words?.some((word) => word.confidence < threshold)) return 0;
  const tokens = alignWordsToDisplayTokens(segment.text, words);
  return buildRuns(tokens, segment.wordCorrections, threshold, false).filter(
    (run) => run.kind === "original" && run.lowConfidence
  ).length;
}

/**
 * How many underlined runs one day's passages show. The answer for a list of passages is kept
 * while the list (and the threshold) stay the same, so a poll that changes another day does not
 * read a long transcript again.
 */
export function countWordsToCheck(
  segments: TranscriptSegment[] | undefined,
  threshold: number
): number {
  if (!segments) return 0;
  const known = countsByDay.get(segments);
  if (known && known.threshold === threshold) return known.count;
  let count = 0;
  for (const segment of segments) count += countInSegment(segment, threshold);
  countsByDay.set(segments, { threshold, count });
  return count;
}

/**
 * The underlined runs the reader can reach under `root`, in reading order. A day the reader has
 * collapsed stays mounted with `hidden` set, so its words are left out: they are not in the
 * count, and scrolling to or focusing one does nothing.
 */
export function wordsToCheckIn(root: ParentNode): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>("[data-day-id] [data-low-confidence]")
  ).filter((word) => !word.closest("[hidden]"));
}

/**
 * Where the reader was when the word they were at is no longer among `words` (corrected, accepted
 * or its day collapsed): the index of the first word that follows it in the page, or
 * `words.length` when none does. When the word has left the page altogether, `fallback` (where it
 * had been in the list) stands in, as the word now there is the next one.
 */
export function indexAfterWord(
  words: HTMLElement[],
  gone: HTMLElement,
  fallback: number
): number {
  if (!gone.isConnected) return Math.min(Math.max(fallback, 0), words.length);
  const next = words.findIndex(
    (word) =>
      gone.compareDocumentPosition(word) & Node.DOCUMENT_POSITION_FOLLOWING
  );
  return next < 0 ? words.length : next;
}

/**
 * The place to go to from `current` (-1 when there is none yet): the next one, or the previous
 * one, wrapping round at either end. Null when there is nothing to go to.
 */
export function stepWordIndex(
  total: number,
  current: number,
  direction: 1 | -1
): number | null {
  if (total <= 0) return null;
  if (current < 0 || current >= total) return direction === 1 ? 0 : total - 1;
  return (current + direction + total) % total;
}

/** Where the reader is among `words`: the one with focus (or holding it), else -1. */
export function focusedWordIndex(
  words: HTMLElement[],
  active: Element | null
): number {
  if (!active) return -1;
  return words.findIndex((word) => word === active || word.contains(active));
}

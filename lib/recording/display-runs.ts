import type { TranscriptSegment, Word, WordCorrection } from "./types";
import {
  alignWordsToDisplayTokens,
  type DisplayToken,
  displayRangeForWordRange,
} from "./word-alignment";

// Runs are expressed in DISPLAY TOKEN indices (positions in the
// alignWordsToDisplayTokens() output) — never in the underlying lexical
// `words` array indices, since what's rendered is the properly-formatted
// phrase text, not the raw per-word recognition tokens. Corrections are
// still submitted to the backend in lexical indices (wordStart/wordEnd),
// since that's what the original words array — and any existing
// WordCorrection this run came from — are keyed on.
export interface OriginalRun {
  kind: "original";
  start: number; // inclusive, display token index
  end: number; // inclusive, display token index
  lowConfidence: boolean;
}

export interface CorrectedRun {
  kind: "corrected";
  start: number; // inclusive, display token index
  end: number; // inclusive, display token index
  text: string;
  wordStart: number; // the underlying WordCorrection's own lexical range —
  wordEnd: number; // used to re-edit the exact same correction.
}

export type Run = OriginalRun | CorrectedRun;

// Groups tokens[from..to] (inclusive) into runs of consecutive
// below/above-threshold confidence. When `suppressHighlighting` is set
// (the segment has been accepted via the "accept all" action), every run
// renders as if above-threshold — clearing the low-confidence highlighting
// without touching the underlying text or per-word confidence data.
function groupByConfidence(
  tokens: DisplayToken[],
  from: number,
  to: number,
  threshold: number,
  suppressHighlighting = false
): OriginalRun[] {
  const runs: OriginalRun[] = [];
  for (let i = from; i <= to; i++) {
    const lowConfidence =
      !suppressHighlighting && tokens[i].confidence < threshold;
    const last = runs[runs.length - 1];
    if (last && last.lowConfidence === lowConfidence) {
      last.end = i;
    } else {
      runs.push({ kind: "original", start: i, end: i, lowConfidence });
    }
  }
  return runs;
}

// Splices active word_corrections (given in lexical word indices) into the
// display-token stream, so untouched tokens keep rendering with their own
// confidence/timing while corrected ranges render as a single replacement.
interface CorrectionRange {
  start: number; // display token index
  end: number; // display token index
  text: string;
  wordStart: number;
  wordEnd: number;
}

// Corrections are non-overlapping in *lexical* word indices (enforced by
// the backend), but a single display token can span many lexical words —
// so two otherwise-disjoint corrections can still map onto the same
// display-token range. Merge those into one, rather than rendering
// duplicate/overlapping corrected spans for the same tokens. Merely
// touching (adjacent, non-overlapping) ranges are left as separate runs —
// two adjacent corrected spans render fine and aren't a correctness issue.
function mergeOverlappingCorrectionRanges(
  ranges: CorrectionRange[]
): CorrectionRange[] {
  // Secondary sort on wordStart: when multiple corrections map onto the
  // same display-token start (coarse tokenisation), the backend's
  // word_corrections array isn't guaranteed to already be in lexical
  // order, so relying on array order alone could merge "Y X" instead of
  // "X Y".
  const sorted = [...ranges].sort(
    (a, b) => a.start - b.start || a.wordStart - b.wordStart
  );
  const merged: CorrectionRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
      last.wordStart = Math.min(last.wordStart, r.wordStart);
      last.wordEnd = Math.max(last.wordEnd, r.wordEnd);
      last.text = `${last.text} ${r.text}`;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

export function buildRuns(
  tokens: DisplayToken[],
  corrections: WordCorrection[] | undefined,
  threshold: number,
  suppressHighlighting = false
): Run[] {
  const correctionRanges = mergeOverlappingCorrectionRanges(
    (corrections ?? [])
      .map((c) => {
        const range = displayRangeForWordRange(
          tokens,
          c.startWordIndex,
          c.endWordIndex
        );
        return range
          ? {
              start: range.start,
              end: range.end,
              text: c.text,
              wordStart: c.startWordIndex,
              wordEnd: c.endWordIndex,
            }
          : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
  );

  const runs: Run[] = [];
  let cursor = 0;
  for (const c of correctionRanges) {
    if (c.start > cursor) {
      runs.push(
        ...groupByConfidence(
          tokens,
          cursor,
          c.start - 1,
          threshold,
          suppressHighlighting
        )
      );
    }
    runs.push({
      kind: "corrected",
      start: c.start,
      end: c.end,
      text: c.text,
      wordStart: c.wordStart,
      wordEnd: c.wordEnd,
    });
    cursor = c.end + 1;
  }
  if (cursor < tokens.length) {
    runs.push(
      ...groupByConfidence(
        tokens,
        cursor,
        tokens.length - 1,
        threshold,
        suppressHighlighting
      )
    );
  }
  return runs;
}

// A whole-section correction replaces the words, and a section without word
// times has none to draw: either is one paragraph.
export function drawsWords<
  S extends Pick<TranscriptSegment, "correctedText" | "words">,
>(segment: S): segment is S & { words: Word[] } {
  return segment.correctedText === undefined && !!segment.words;
}

// transcribe-api's domain/unsure_words.py has the same rule, for Ask: change
// them together.
export function hasUnsureWords(
  segment: Pick<
    TranscriptSegment,
    "text" | "correctedText" | "words" | "wordCorrections" | "accepted"
  >,
  threshold: number
): boolean {
  if (!drawsWords(segment)) return false;
  const tokens = alignWordsToDisplayTokens(segment.text, segment.words);
  return buildRuns(
    tokens,
    segment.wordCorrections,
    threshold,
    segment.accepted
  ).some((run) => run.kind === "original" && run.lowConfidence);
}

export interface ShownPiece {
  text: string;
  // Undefined for a paragraph, which has no word times.
  startTime?: number;
}

export function shownPieces(
  segment: Pick<
    TranscriptSegment,
    "text" | "correctedText" | "words" | "wordCorrections"
  >
): ShownPiece[] {
  if (!drawsWords(segment)) {
    return [{ text: segment.correctedText ?? segment.text }];
  }
  const tokens = alignWordsToDisplayTokens(segment.text, segment.words);
  return piecesOfRuns(tokens, buildRuns(tokens, segment.wordCorrections, 0));
}

export function piecesOfRuns(
  tokens: DisplayToken[],
  runs: Run[]
): ShownPiece[] {
  const pieces: ShownPiece[] = [];
  for (const run of runs) {
    if (run.kind === "corrected") {
      pieces.push({ text: run.text, startTime: tokens[run.start].startTime });
      continue;
    }
    for (let i = run.start; i <= run.end; i++) {
      pieces.push({ text: tokens[i].text, startTime: tokens[i].startTime });
    }
  }
  return pieces;
}

// Each piece is drawn followed by a space, and the search's index counts it
// the same way, so a match's offsets are offsets in the text as drawn.
export function shownOffsets(
  tokens: DisplayToken[],
  runs: Run[]
): { runAt: number[]; tokenAt: number[] } {
  const runAt: number[] = [];
  const tokenAt: number[] = new Array(tokens.length).fill(-1);
  let offset = 0;
  for (const run of runs) {
    runAt.push(offset);
    if (run.kind === "corrected") {
      offset += run.text.length + 1;
      continue;
    }
    for (let i = run.start; i <= run.end; i++) {
      tokenAt[i] = offset;
      offset += tokens[i].text.length + 1;
    }
  }
  return { runAt, tokenAt };
}

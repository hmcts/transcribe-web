import { isAnnouncement } from "./announcements";
import { shownPieces } from "./display-runs";
import type { TranscriptSegment } from "./types";

export const MIN_QUERY_LETTERS = 2;
export const MAX_QUERY_LENGTH = 200;
export const LEAD_IN_SECONDS = 2;
export const CONTEXT_WORDS = 10;

const SPACE = 0x20;
const APOSTROPHE = 0x27;
// Between sections in a day's text: never folded to a space, so a phrase
// cannot run from one section into the next.
const SECTION_BREAK = 0;
const APOSTROPHES = new Set([0x27, 0x2bc, 0x2018, 0x2019, 0x201b, 0xff07]);
const WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u;

// Folding keeps every string's length, so an offset in the folded text is the
// same offset in the text as drawn. 0 means "not worked out yet".
const foldedUnits = new Uint16Array(0x10000);

function foldUnit(unit: number): number {
  const known = foldedUnits[unit];
  if (known !== 0) return known;
  let folded = SPACE;
  if (unit >= 0xd800 && unit <= 0xdfff) {
    folded = unit;
  } else if (APOSTROPHES.has(unit)) {
    folded = APOSTROPHE;
  } else {
    const character = String.fromCharCode(unit);
    if (WORD_CHARACTER.test(character)) {
      const base = character.normalize("NFD").charAt(0).toLowerCase();
      folded = base.length === 1 ? base.charCodeAt(0) : unit;
    }
  }
  foldedUnits[unit] = folded;
  return folded;
}

function fromUnits(units: Uint16Array): string {
  const parts: string[] = [];
  for (let at = 0; at < units.length; at += 8192) {
    parts.push(
      String.fromCharCode.apply(
        null,
        units.subarray(at, at + 8192) as unknown as number[]
      )
    );
  }
  return parts.join("");
}

/**
 * Case, accents and the kind of apostrophe ignored; every other character
 * that is not part of a word becomes a space.
 */
export function foldForSearch(text: string): string {
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    units[i] = unit === SECTION_BREAK ? SECTION_BREAK : foldUnit(unit);
  }
  return fromUnits(units);
}

/**
 * What the judge typed, as a pattern for a day's folded text: each word in
 * turn, any spaces or punctuation between them, starting at the start of a
 * word. Null for less than two letters or digits.
 */
export function searchPattern(query: string): RegExp | null {
  const words = foldForSearch(
    query.slice(0, MAX_QUERY_LENGTH).replaceAll("\0", " ")
  )
    .split(" ")
    .filter((word) => word.length > 0);
  const letters = words.reduce(
    (count, word) => count + word.replaceAll("'", "").length,
    0
  );
  if (letters < MIN_QUERY_LETTERS) return null;
  const escaped = words.map((word) =>
    word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  return new RegExp(`(?<![^ \\0])${escaped.join(" +")}`, "g");
}

/** The text a day shows, for searching: one per day, built once. */
export interface DayIndex {
  readonly dayId: string;
  // Sections joined by a break, each section's pieces by a space.
  readonly shown: string;
  readonly folded: string;
  readonly sectionStarts: Int32Array;
  readonly sectionIds: readonly string[];
  readonly speakers: readonly string[];
  readonly sectionTimes: Float64Array;
  readonly pieceStarts: Int32Array;
  // NaN for a paragraph, which has no word times.
  readonly pieceTimes: Float64Array;
}

/** An automated announcement is folded away, not part of the hearing (DIAAT-458). */
export function indexDay(
  dayId: string,
  segments: readonly TranscriptSegment[]
): DayIndex {
  const parts: string[] = [];
  const sectionStarts: number[] = [];
  const sectionIds: string[] = [];
  const speakers: string[] = [];
  const sectionTimes: number[] = [];
  const pieceStarts: number[] = [];
  const pieceTimes: number[] = [];
  let offset = 0;
  for (const segment of segments) {
    if (isAnnouncement(segment)) continue;
    if (sectionIds.length > 0) {
      parts.push(String.fromCharCode(SECTION_BREAK));
      offset += 1;
    }
    sectionStarts.push(offset);
    sectionIds.push(segment.id);
    speakers.push(segment.speaker);
    sectionTimes.push(segment.startTime);
    shownPieces(segment).forEach((piece, place) => {
      if (place > 0) {
        parts.push(" ");
        offset += 1;
      }
      pieceStarts.push(offset);
      pieceTimes.push(piece.startTime ?? Number.NaN);
      parts.push(piece.text);
      offset += piece.text.length;
    });
  }
  const shown = parts.join("");
  return {
    dayId,
    shown,
    folded: foldForSearch(shown),
    sectionStarts: Int32Array.from(sectionStarts),
    sectionIds,
    speakers,
    sectionTimes: Float64Array.from(sectionTimes),
    pieceStarts: Int32Array.from(pieceStarts),
    pieceTimes: Float64Array.from(pieceTimes),
  };
}

/** Where each match starts and ends in the day's text. */
export interface DayMatches {
  readonly starts: Int32Array;
  readonly ends: Int32Array;
}

export const NO_MATCHES: DayMatches = {
  starts: new Int32Array(0),
  ends: new Int32Array(0),
};

export function searchDay(index: DayIndex, pattern: RegExp): DayMatches {
  let starts = new Int32Array(64);
  let ends = new Int32Array(64);
  let count = 0;
  pattern.lastIndex = 0;
  for (
    let match = pattern.exec(index.folded);
    match !== null;
    match = pattern.exec(index.folded)
  ) {
    if (count === starts.length) {
      const grownStarts = new Int32Array(count * 2);
      grownStarts.set(starts);
      starts = grownStarts;
      const grownEnds = new Int32Array(count * 2);
      grownEnds.set(ends);
      ends = grownEnds;
    }
    starts[count] = match.index;
    ends[count] = match.index + match[0].length;
    count += 1;
  }
  return { starts: starts.slice(0, count), ends: ends.slice(0, count) };
}

// The last position in `sorted` holding a value no greater than `value`.
function lastAtOrBefore(sorted: Int32Array, value: number): number {
  let low = 0;
  let high = sorted.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] <= value) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function isSpace(unit: number): boolean {
  return unit === 0x20 || (unit >= 0x09 && unit <= 0x0d) || unit === 0xa0;
}

function lastWords(text: string, count: number): string {
  let at = text.length;
  for (let words = 0; at > 0 && words <= count; ) {
    while (at > 0 && isSpace(text.charCodeAt(at - 1))) at -= 1;
    if (words === count) break;
    while (at > 0 && !isSpace(text.charCodeAt(at - 1))) at -= 1;
    words += 1;
  }
  const kept = text.slice(at).trimStart();
  return at > 0 && kept.length > 0 ? `…${kept}` : text.trimStart();
}

function firstWords(text: string, count: number): string {
  let at = 0;
  for (let words = 0; at < text.length && words <= count; ) {
    while (at < text.length && isSpace(text.charCodeAt(at))) at += 1;
    if (words === count) break;
    while (at < text.length && !isSpace(text.charCodeAt(at))) at += 1;
    words += 1;
  }
  const kept = text.slice(0, at).trimEnd();
  return at < text.length && kept.length > 0 ? `${kept}…` : text.trimEnd();
}

/** One match, as the page shows and plays it. */
export interface SearchHit {
  dayId: string;
  sectionId: string;
  speaker: string;
  // When the match is said: its first word's time, else its section's start.
  time: number;
  // Where the audio goes: a little before the match, never before its section.
  seekTime: number;
  // The match in its section's text as drawn.
  from: number;
  to: number;
  before: string;
  match: string;
  after: string;
}

export function hitAt(
  index: DayIndex,
  matches: DayMatches,
  place: number
): SearchHit {
  const start = matches.starts[place];
  const end = matches.ends[place];
  const section = lastAtOrBefore(index.sectionStarts, start);
  const sectionFrom = index.sectionStarts[section];
  const sectionTo =
    section + 1 < index.sectionStarts.length
      ? index.sectionStarts[section + 1] - 1
      : index.shown.length;
  const piece = lastAtOrBefore(index.pieceStarts, start);
  const pieceTime = piece >= 0 ? index.pieceTimes[piece] : Number.NaN;
  const sectionTime = index.sectionTimes[section];
  const time = Number.isNaN(pieceTime) ? sectionTime : pieceTime;
  return {
    dayId: index.dayId,
    sectionId: index.sectionIds[section],
    speaker: index.speakers[section],
    time,
    seekTime: Number.isNaN(pieceTime)
      ? sectionTime
      : Math.max(sectionTime, pieceTime - LEAD_IN_SECONDS),
    from: start - sectionFrom,
    to: end - sectionFrom,
    before: lastWords(index.shown.slice(sectionFrom, start), CONTEXT_WORDS),
    match: index.shown.slice(start, end),
    after: firstWords(index.shown.slice(end, sectionTo), CONTEXT_WORDS),
  };
}

/** The matches in one section, in its text as drawn. */
export interface SectionMarks {
  readonly ranges: readonly (readonly [number, number])[];
  // Which range is the current result, if one is.
  readonly current?: number;
}

export function marksBySection(
  index: DayIndex,
  matches: DayMatches,
  current?: number
): ReadonlyMap<string, SectionMarks> {
  const bySection = new Map<
    string,
    { ranges: [number, number][]; current?: number }
  >();
  for (let place = 0; place < matches.starts.length; place++) {
    const start = matches.starts[place];
    const section = lastAtOrBefore(index.sectionStarts, start);
    const sectionFrom = index.sectionStarts[section];
    const id = index.sectionIds[section];
    let marks = bySection.get(id);
    if (!marks) {
      marks = { ranges: [] };
      bySection.set(id, marks);
    }
    if (place === current) marks.current = marks.ranges.length;
    marks.ranges.push([start - sectionFrom, matches.ends[place] - sectionFrom]);
  }
  return bySection;
}

/** A match, or the part of one, in a piece of text. */
export interface MarkPiece {
  from: number;
  to: number;
  current: boolean;
  // A match across words is drawn in parts, one in each word's piece.
  opens: boolean;
  closes: boolean;
}

/** The parts of a piece of text at `at` in its section that a mark covers. */
export function marksWithin(
  marks: SectionMarks,
  at: number,
  length: number
): MarkPiece[] {
  const within: MarkPiece[] = [];
  const ranges = marks.ranges;
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ranges[middle][1] <= at) low = middle + 1;
    else high = middle;
  }
  for (let place = low; place < ranges.length; place++) {
    const [from, to] = ranges[place];
    if (from >= at + length) break;
    within.push({
      from: Math.max(from, at) - at,
      to: Math.min(to, at + length) - at,
      current: place === marks.current,
      opens: from >= at,
      closes: to <= at + length,
    });
  }
  return within;
}

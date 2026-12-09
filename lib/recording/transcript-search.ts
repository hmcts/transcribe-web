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
const AT_WORD_START = "(?<![^ \\0])";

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

function inWord(unit: number | undefined): boolean {
  return (
    unit !== undefined &&
    unit !== SPACE &&
    unit !== APOSTROPHE &&
    unit !== SECTION_BREAK
  );
}

export function foldForSearch(text: string): string {
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    units[i] = unit === SECTION_BREAK ? SECTION_BREAK : foldUnit(unit);
  }
  // An apostrophe within a word is part of it (don't, claimant's); anywhere
  // else it is a quotation mark.
  for (let i = 0; i < units.length; i++) {
    if (
      units[i] === APOSTROPHE &&
      !(inWord(units[i - 1]) && inWord(units[i + 1]))
    ) {
      units[i] = SPACE;
    }
  }
  return fromUnits(units);
}

export function searchPattern(query: string): RegExp | null {
  const words = foldForSearch(
    query.normalize("NFC").slice(0, MAX_QUERY_LENGTH).replaceAll("\0", " ")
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
  return new RegExp(`${AT_WORD_START}${escaped.join(" +")}`, "g");
}

export interface DayIndex {
  readonly dayId: string;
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
    // A message from the hearing platform, folded away on the page (DIAAT-458).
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

export interface SearchHit {
  dayId: string;
  sectionId: string;
  speaker: string;
  time: number;
  seekTime: number;
  // Where the match starts in its section's text as drawn.
  from: number;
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
    before: lastWords(index.shown.slice(sectionFrom, start), CONTEXT_WORDS),
    match: index.shown.slice(start, end),
    after: firstWords(index.shown.slice(end, sectionTo), CONTEXT_WORDS),
  };
}

export interface SectionMarks {
  // In the section's text as drawn.
  readonly ranges: readonly (readonly [number, number])[];
  // An index into `ranges`, not a result's place.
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

export interface MarkPiece {
  from: number;
  to: number;
  current: boolean;
  // A match across words is drawn in parts, one in each word's piece.
  opens: boolean;
  closes: boolean;
}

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

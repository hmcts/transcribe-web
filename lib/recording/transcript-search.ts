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
// Diacritics, but for the virama that with ෙ writes Sinhala's ේ.
const ONLY_ACCENTS = /^[^\P{Diacritic}\u0dca]*$/u;
const LETTER_OR_NUMBER = /[\p{L}\p{N}]/gu;
// Unseen within a word, so skipped there as a precomposed letter's accent is:
// an accent stored as a mark of its own (e + U+0301), as text pasted from some
// sources has it, a soft hyphen and the joiners.
const UNSEEN = "\\u0300-\\u036f\\u00ad\\u200c\\u200d\\u2060\\ufeff";
const UNSEEN_UNIT = new RegExp(`[${UNSEEN}]`);
const UNSEEN_UNITS = new RegExp(`[${UNSEEN}]`, "g");
const SKIP_UNSEEN = `[${UNSEEN}]*`;
const AT_WORD_START = `(?<![^ \\0${UNSEEN}]${SKIP_UNSEEN})`;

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
    if (UNSEEN_UNIT.test(character)) {
      folded = unit;
    } else if (WORD_CHARACTER.test(character)) {
      // Only accents come off, not the rest of a Hangul syllable or of a
      // vowel sign written in two parts.
      const parts = character.normalize("NFD");
      const base = (
        ONLY_ACCENTS.test(parts.slice(1)) ? parts.charAt(0) : character
      ).toLowerCase();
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

// The unit beside `at`, looking past unseen ones.
function seenBeside(
  units: Uint16Array,
  at: number,
  by: 1 | -1
): number | undefined {
  let i = at + by;
  while (UNSEEN_UNIT.test(String.fromCharCode(units[i] ?? SPACE))) i += by;
  return units[i];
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
      !(inWord(seenBeside(units, i, -1)) && inWord(seenBeside(units, i, 1)))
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
    .replace(UNSEEN_UNITS, "")
    .split(" ")
    .filter((word) => word.length > 0);
  const letters = words.reduce(
    (count, word) => count + (word.match(LETTER_OR_NUMBER)?.length ?? 0),
    0
  );
  if (letters < MIN_QUERY_LETTERS) return null;
  const escaped = words.map((word) =>
    Array.from(
      word,
      (character) =>
        `${character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${SKIP_UNSEEN}`
    ).join("")
  );
  return new RegExp(`${AT_WORD_START}${escaped.join(` [ ${UNSEEN}]*`)}`, "g");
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
  // Every section of the day in order, searched or not, and the place among
  // them of each section searched.
  readonly daySectionIds: readonly string[];
  readonly dayPlaces: Int32Array;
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
  const daySectionIds: string[] = [];
  const dayPlaces: number[] = [];
  let offset = 0;
  for (const segment of segments) {
    daySectionIds.push(segment.id);
    // A message from the hearing platform, folded away on the page (DIAAT-458).
    if (isAnnouncement(segment)) continue;
    dayPlaces.push(daySectionIds.length - 1);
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
    daySectionIds,
    dayPlaces: Int32Array.from(dayPlaces),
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

function firstAtOrAfter(sorted: Int32Array, value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

function sectionEnd(index: DayIndex, section: number): number {
  return section + 1 < index.sectionStarts.length
    ? index.sectionStarts[section + 1] - 1
    : index.shown.length;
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
  // Its place among its section's matches, which an edit to the section
  // keeps unless the edit adds or takes away a match before it.
  inSection: number;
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
  const sectionTo = sectionEnd(index, section);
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
    inSection: place - firstAtOrAfter(matches.starts, sectionFrom),
    before: lastWords(index.shown.slice(sectionFrom, start), CONTEXT_WORDS),
    match: index.shown.slice(start, end),
    after: firstWords(index.shown.slice(end, sectionTo), CONTEXT_WORDS),
  };
}

/** Which of a day's matches is the given one among its section's, or -1. */
export function placeInDay(
  index: DayIndex,
  matches: DayMatches,
  sectionId: string,
  inSection: number
): number {
  const section = index.sectionIds.indexOf(sectionId);
  if (section < 0 || inSection < 0) return -1;
  const place =
    firstAtOrAfter(matches.starts, index.sectionStarts[section]) + inSection;
  return matches.starts[place] < sectionEnd(index, section) ? place : -1;
}

/**
 * Where a result was when it was gone to, so that it can be found again once
 * its day's text has changed.
 */
export interface ResultAnchor {
  readonly index: DayIndex;
  readonly start: number;
  readonly end: number;
}

export function anchorAt(
  index: DayIndex,
  matches: DayMatches,
  place: number
): ResultAnchor {
  return { index, start: matches.starts[place], end: matches.ends[place] };
}

/**
 * A result found again or, if it is gone, the places Next and Previous go on
 * to: the first match that could be after it and the last that could be
 * before it, so that neither passes one.
 */
export type AnchorPlace =
  | { readonly found: true; readonly place: number }
  | { readonly found: false; readonly next: number; readonly previous: number };

function placesAround(
  matches: DayMatches,
  from: number,
  to: number
): AnchorPlace {
  return {
    found: false,
    next: firstAtOrAfter(matches.starts, from),
    previous: firstAtOrAfter(matches.starts, to) - 1,
  };
}

function placeAt(matches: DayMatches, at: number): AnchorPlace {
  const place = firstAtOrAfter(matches.starts, at);
  return matches.starts[place] === at
    ? { found: true, place }
    : { found: false, next: place, previous: place - 1 };
}

// Enough text either side of a match to tell it from the others in an edit.
const SAME_TEXT_EITHER_SIDE = 5;

function textEitherSide(text: string, from: number, to: number): string {
  const before = text.slice(Math.max(0, from - SAME_TEXT_EITHER_SIDE), from);
  return `${before}\0${text.slice(to, to + SAME_TEXT_EITHER_SIDE)}`;
}

/**
 * The result once the text it is in has been edited. It is where it was if
 * the text up to its end is the same, or as far from the end if the text from
 * its start on is. If neither, it was in the edit: what lies between the text
 * the old and new share at the start and at the end, which a word can run
 * into. There, it is the one match, if just one, with the same text either
 * side of it. `from` is where the new text starts in the day.
 */
function placeThroughEdit(
  before: string,
  start: number,
  end: number,
  after: string,
  from: number,
  matches: DayMatches
): AnchorPlace {
  const shorter = Math.min(before.length, after.length);
  let sameAtStart = 0;
  while (sameAtStart < shorter && before[sameAtStart] === after[sameAtStart]) {
    sameAtStart += 1;
  }
  let sameAtEnd = 0;
  while (
    sameAtEnd < shorter &&
    before[before.length - 1 - sameAtEnd] ===
      after[after.length - 1 - sameAtEnd]
  ) {
    sameAtEnd += 1;
  }
  if (end <= sameAtStart) return placeAt(matches, from + start);
  if (start >= before.length - sameAtEnd) {
    return placeAt(matches, from + start + after.length - before.length);
  }
  // Where text repeats, what is shared at the start and at the end overlap:
  // the edit could be anywhere along the repeat.
  const editEnd = after.length - Math.min(sameAtEnd, shorter - sameAtStart);
  const first = firstAtOrAfter(matches.ends, from + sameAtStart + 1);
  const last = firstAtOrAfter(matches.starts, from + editEnd);
  const was = textEitherSide(before, start, end);
  const same: number[] = [];
  for (let place = first; place < last; place++) {
    const around = textEitherSide(
      after,
      matches.starts[place] - from,
      matches.ends[place] - from
    );
    if (around === was) same.push(place);
  }
  return same.length === 1
    ? { found: true, place: same[0] }
    : { found: false, next: first, previous: last - 1 };
}

function startOf(index: DayIndex, section: number): number {
  return section < index.sectionIds.length
    ? index.sectionStarts[section]
    : index.folded.length;
}

// The searched text of a day from one section to before another, with each
// break between sections the space that combining them puts there.
function textOf(index: DayIndex, first: number, end: number): string {
  return index.folded
    .slice(index.sectionStarts[first], sectionEnd(index, end - 1))
    .replaceAll("\0", " ");
}

/**
 * The place among a day's matches of the result anchored, if it is still
 * there; if not, the places Next and Previous go on to.
 */
export function placeOfAnchor(
  index: DayIndex,
  matches: DayMatches,
  anchor: ResultAnchor
): AnchorPlace {
  const was = anchor.index;
  const section = lastAtOrBefore(was.sectionStarts, anchor.start);
  const placeInDay = was.dayPlaces[section];
  const placesNow = new Map(index.daySectionIds.map((id, at) => [id, at]));
  const inDay = placesNow.get(was.daySectionIds[placeInDay]);
  if (inDay !== undefined) {
    const now = firstAtOrAfter(index.dayPlaces, inDay);
    // No longer searched, as an announcement is not.
    if (index.dayPlaces[now] !== inDay) {
      const at = startOf(index, now);
      return placesAround(matches, at, at);
    }
    const from = was.sectionStarts[section];
    return placeThroughEdit(
      textOf(was, section, section + 1),
      anchor.start - from,
      anchor.end - from,
      textOf(index, now, now + 1),
      index.sectionStarts[now],
      matches
    );
  }
  // Gone from the day, it was combined with a section next to it. The nearest
  // sections either side that are still in the day hold between them what it
  // became.
  let before = placeInDay - 1;
  while (before >= 0 && !placesNow.has(was.daySectionIds[before])) {
    before -= 1;
  }
  let after = placeInDay + 1;
  while (
    after < was.daySectionIds.length &&
    !placesNow.has(was.daySectionIds[after])
  ) {
    after += 1;
  }
  const beforeNow = placesNow.get(was.daySectionIds[before]) ?? -1;
  const afterNow =
    placesNow.get(was.daySectionIds[after]) ?? index.daySectionIds.length;
  const first = firstAtOrAfter(index.dayPlaces, beforeNow + 1);
  const end = firstAtOrAfter(index.dayPlaces, afterNow);
  if (first === end) {
    const at = startOf(index, first);
    return placesAround(matches, at, at);
  }
  const wasFirst = firstAtOrAfter(was.dayPlaces, before + 1);
  const from = was.sectionStarts[wasFirst];
  return placeThroughEdit(
    textOf(was, wasFirst, firstAtOrAfter(was.dayPlaces, after)),
    anchor.start - from,
    anchor.end - from,
    textOf(index, first, end),
    index.sectionStarts[first],
    matches
  );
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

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
    before: lastWords(index.shown.slice(sectionFrom, start), CONTEXT_WORDS),
    match: index.shown.slice(start, end),
    after: firstWords(index.shown.slice(end, sectionTo), CONTEXT_WORDS),
  };
}

/**
 * Where a result was when it was gone to, so that it can be found again once
 * its day's text has changed.
 */
export interface ResultAnchor {
  readonly index: DayIndex;
  readonly matches: DayMatches;
  readonly start: number;
  readonly end: number;
}

export function anchorAt(
  index: DayIndex,
  matches: DayMatches,
  place: number
): ResultAnchor {
  return {
    index,
    matches,
    start: matches.starts[place],
    end: matches.ends[place],
  };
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

function textBefore(text: string, at: number): string {
  return text.slice(Math.max(0, at - SAME_TEXT_EITHER_SIDE), at);
}

function textAfter(text: string, at: number): string {
  return text.slice(at, at + SAME_TEXT_EITHER_SIDE);
}

function lazily<T>(make: () => T): () => T {
  let made: T | undefined;
  return () => {
    made ??= make();
    return made;
  };
}

// Folding takes out stops, so they are looked for in the text as shown.
const STOP = /[.?!,;:\0]/;

function breakClarity(shown: string, from: number, to: number): Uint8Array {
  const clarity = new Uint8Array(to - from + 1);
  let afterSeen = from;
  while (afterSeen > 0 && isSpace(shown.charCodeAt(afterSeen - 1))) {
    afterSeen -= 1;
  }
  for (let at = from; at <= to; at++) {
    if (!isSpace(shown.charCodeAt(at - 1))) afterSeen = at;
    if (
      at <= 0 ||
      at >= shown.length ||
      STOP.test(shown.charAt(afterSeen - 1))
    ) {
      clarity[at - from] = 2;
    } else if (
      WORD_CHARACTER.test(shown.charAt(at - 1)) &&
      WORD_CHARACTER.test(shown.charAt(at))
    ) {
      clarity[at - from] = 0;
    } else {
      clarity[at - from] = 1;
    }
  }
  return clarity;
}

// Combining sections puts a space where the break between them was.
function shownUnit(shown: string, at: number): number {
  const unit = shown.charCodeAt(at);
  return unit === SECTION_BREAK ? SPACE : unit;
}

/**
 * Where text put in or taken out along a repeat was: where the shown texts,
 * with the case and stops folding takes out, say it could be, and there at
 * the clearest breaks, as someone reading it would take it. The first and
 * the last place as clear.
 */
function placesAlongRepeat(
  shownBefore: string,
  shownAfter: string,
  sameAtStart: number,
  sameAtEnd: number
): readonly [number, number] {
  const shorter = Math.min(shownBefore.length, shownAfter.length);
  let shownAtStart = 0;
  while (
    shownAtStart < sameAtStart &&
    shownUnit(shownBefore, shownAtStart) === shownUnit(shownAfter, shownAtStart)
  ) {
    shownAtStart += 1;
  }
  let shownAtEnd = 0;
  while (
    shownAtEnd < sameAtEnd &&
    shownUnit(shownBefore, shownBefore.length - 1 - shownAtEnd) ===
      shownUnit(shownAfter, shownAfter.length - 1 - shownAtEnd)
  ) {
    shownAtEnd += 1;
  }
  // Shown texts that differ elsewhere too cannot say.
  const shownSay = shorter - shownAtEnd <= shownAtStart;
  const low = shorter - (shownSay ? shownAtEnd : sameAtEnd);
  const high = shownSay ? shownAtStart : sameAtStart;
  const longer =
    shownBefore.length > shownAfter.length ? shownBefore : shownAfter;
  const length = longer.length - shorter;
  const atStart = breakClarity(longer, low, high);
  const atEnd = breakClarity(longer, low + length, high + length);
  let first = low;
  let last = low;
  let clearest = -1;
  for (let at = low; at <= high; at++) {
    const clear = atStart[at - low] + atEnd[at - low];
    if (clear > clearest) {
      first = at;
      clearest = clear;
    }
    if (clear === clearest) last = at;
  }
  return [first, last];
}

function unitsOf(text: string, from: number, to: number): Int32Array {
  const units = new Int32Array(to - from);
  for (let at = from; at < to; at++) units[at - from] = text.charCodeAt(at);
  return units;
}

// For each place in `text`, how many of its units from there are the same as
// those `pattern` starts with, in one pass over both.
function sameAsStartOf(pattern: Int32Array, text: Int32Array): Int32Array {
  const units = new Int32Array(pattern.length + 1 + text.length);
  units.set(pattern);
  units[pattern.length] = -1;
  units.set(text, pattern.length + 1);
  const same = new Int32Array(units.length);
  let boxFrom = 0;
  let boxTo = 0;
  for (let at = 1; at < units.length; at++) {
    let length = at < boxTo ? Math.min(boxTo - at, same[at - boxFrom]) : 0;
    while (at + length < units.length && units[length] === units[at + length]) {
      length += 1;
    }
    same[at] = length;
    if (at + length > boxTo) {
      boxFrom = at;
      boxTo = at + length;
    }
  }
  return same.subarray(pattern.length + 1);
}

/**
 * What an edit changed in a stretch of text: what lies between the text the
 * old and new share at the start and at the end, which a word can run into.
 * Text put in or taken out beside the same text could have been anywhere
 * along it, and the shared start and end overlap: it is then taken to start
 * anywhere from `start` to `lastStart`.
 */
interface Edit {
  readonly start: number;
  readonly lastStart: number;
  readonly oldLength: number;
  readonly alongRepeat: boolean;
  // The day's matches now that are in it or run into it, other than one kept.
  readonly first: number;
  readonly end: number;
  // Of the old text, the end of what reaches five characters into it, and
  // the start of what reaches five characters back into it from its end.
  readonly oldTo: number;
  readonly oldFrom: number;
  // Of each text either side of a match in it, the match now with it, or -1
  // if more than one has it now or had it before.
  readonly around: () => ReadonlyMap<string, number>;
  // For each place in the new text, how much of the old text before `oldTo`
  // the new text before it ends with; and how much of the old text from
  // `oldFrom` the new text from it starts with. With the most at any place a
  // match in the edit could take it to.
  readonly endings: () => SameRuns;
  readonly startings: () => SameRuns;
}

interface SameRuns {
  readonly at: Int32Array;
  readonly longest: number;
}

function aroundOf(text: string, start: number, end: number): string {
  return `${textBefore(text, start)}\0${textAfter(text, end)}`;
}

function editBetween(
  before: string,
  after: string,
  shown: () => readonly [string, string],
  wasFrom: number,
  wasMatches: DayMatches,
  nowFrom: number,
  matches: DayMatches
): Edit | null {
  if (before === after) return null;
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
  const alongRepeat = sameAtStart + sameAtEnd > shorter;
  const [start, lastStart] = alongRepeat
    ? placesAlongRepeat(...shown(), sameAtStart, sameAtEnd)
    : [sameAtStart, sameAtStart];
  const oldLength = alongRepeat
    ? before.length - shorter
    : before.length - sameAtEnd - sameAtStart;
  const newEnd = lastStart + oldLength + after.length - before.length;
  let first = firstAtOrAfter(matches.ends, nowFrom + start + 1);
  // Unseen marks the edit puts just after a match kept run it into the edit,
  // and it is still the match kept.
  const into = matches.starts[first] - nowFrom;
  if (into < start) {
    const kept = firstAtOrAfter(wasMatches.starts, wasFrom + into);
    if (
      wasMatches.starts[kept] === wasFrom + into &&
      wasMatches.ends[kept] <= wasFrom + start
    ) {
      first += 1;
    }
  }
  const end = firstAtOrAfter(matches.starts, nowFrom + newEnd);
  const oldTo = Math.min(start + SAME_TEXT_EITHER_SIDE, before.length);
  const oldFrom = Math.max(0, start + oldLength - SAME_TEXT_EITHER_SIDE);
  return {
    start,
    lastStart,
    oldLength,
    alongRepeat,
    first,
    end,
    oldTo,
    oldFrom,
    around: lazily(() => {
      const around = new Map<string, number>();
      for (let place = first; place < end; place++) {
        const both = aroundOf(
          after,
          matches.starts[place] - nowFrom,
          matches.ends[place] - nowFrom
        );
        around.set(both, around.has(both) ? -1 : place);
      }
      const had = new Set<string>();
      const wasEnd = firstAtOrAfter(
        wasMatches.starts,
        wasFrom + lastStart + oldLength
      );
      for (
        let place = firstAtOrAfter(wasMatches.ends, wasFrom + start + 1);
        place < wasEnd;
        place++
      ) {
        const both = aroundOf(
          before,
          wasMatches.starts[place] - wasFrom,
          wasMatches.ends[place] - wasFrom
        );
        if (had.has(both) && around.has(both)) around.set(both, -1);
        had.add(both);
      }
      return around;
    }),
    endings: lazily(() => {
      const same = sameAsStartOf(
        unitsOf(before, 0, oldTo).reverse(),
        unitsOf(after, 0, after.length).reverse()
      );
      const at = new Int32Array(after.length + 1);
      let longest = 0;
      for (let place = 1; place <= after.length; place++) {
        at[place] = same[after.length - place];
        if (place > oldTo) longest = Math.max(longest, at[place]);
      }
      return { at, longest };
    }),
    startings: lazily(() => {
      const at = sameAsStartOf(
        unitsOf(before, oldFrom, before.length),
        unitsOf(after, 0, after.length)
      );
      let longest = 0;
      for (let place = 0; place < newEnd; place++) {
        longest = Math.max(longest, at[place]);
      }
      return { at, longest };
    }),
  };
}

/**
 * A stretch of a day's text, a section or sections combined, and what an
 * edit made of it: from `wasFrom` to `wasTo` in the old text of the day,
 * from `nowFrom` in the new.
 */
interface EditedStretch {
  readonly wasFrom: number;
  readonly wasTo: number;
  readonly nowFrom: number;
  readonly before: string;
  readonly after: string;
  readonly matches: DayMatches;
  readonly edit: Edit | null;
}

// A stretch no longer searched, with where it would be in the new text.
interface GoneStretch {
  readonly wasTo: number;
  readonly goneAt: number;
}

const placesOfSections = new WeakMap<DayIndex, ReadonlyMap<string, number>>();

// Once for each index, as every result of a day is found again in it after
// an edit.
function sectionPlaces(index: DayIndex): ReadonlyMap<string, number> {
  let places = placesOfSections.get(index);
  if (!places) {
    places = new Map(index.daySectionIds.map((id, at) => [id, at]));
    placesOfSections.set(index, places);
  }
  return places;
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

function shownOf(index: DayIndex, first: number, end: number): string {
  return index.shown.slice(
    index.sectionStarts[first],
    sectionEnd(index, end - 1)
  );
}

function stretchOf(
  was: DayIndex,
  wasMatches: DayMatches,
  wasFirst: number,
  wasEnd: number,
  index: DayIndex,
  first: number,
  end: number,
  matches: DayMatches
): EditedStretch {
  const before = textOf(was, wasFirst, wasEnd);
  const after = textOf(index, first, end);
  const wasFrom = was.sectionStarts[wasFirst];
  const nowFrom = index.sectionStarts[first];
  return {
    wasFrom,
    wasTo: sectionEnd(was, wasEnd - 1),
    nowFrom,
    before,
    after,
    matches,
    edit: editBetween(
      before,
      after,
      () => [shownOf(was, wasFirst, wasEnd), shownOf(index, first, end)],
      wasFrom,
      wasMatches,
      nowFrom,
      matches
    ),
  };
}

function stretchAt(
  was: DayIndex,
  wasMatches: DayMatches,
  index: DayIndex,
  matches: DayMatches,
  at: number
): EditedStretch | GoneStretch {
  const section = lastAtOrBefore(was.sectionStarts, at);
  const placeInDay = was.dayPlaces[section];
  const placesNow = sectionPlaces(index);
  const inDay = placesNow.get(was.daySectionIds[placeInDay]);
  if (inDay !== undefined) {
    const now = firstAtOrAfter(index.dayPlaces, inDay);
    // No longer searched, as an announcement is not.
    if (index.dayPlaces[now] !== inDay) {
      return { wasTo: sectionEnd(was, section), goneAt: startOf(index, now) };
    }
    return stretchOf(
      was,
      wasMatches,
      section,
      section + 1,
      index,
      now,
      now + 1,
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
  const wasFirst = firstAtOrAfter(was.dayPlaces, before + 1);
  const wasEnd = firstAtOrAfter(was.dayPlaces, after);
  if (first === end) {
    return {
      wasTo: sectionEnd(was, wasEnd - 1),
      goneAt: startOf(index, first),
    };
  }
  return stretchOf(
    was,
    wasMatches,
    wasFirst,
    wasEnd,
    index,
    first,
    end,
    matches
  );
}

// Whether a match in the edit is followed by what followed a match kept, up
// to five characters into the text the edit replaced, or preceded by what
// preceded a match moved, from five characters back into it: the edit could
// have put that match there.
function followedInEdit(
  stretch: EditedStretch,
  edit: Edit,
  to: number
): boolean {
  // The edit takes in no old text after its start, so a match kept is still
  // followed by all that followed it.
  if (edit.oldTo === edit.start) return false;
  const length = edit.oldTo - to;
  const endings = edit.endings();
  if (length > endings.longest) return false;
  for (let place = edit.first; place < edit.end; place++) {
    const at = stretch.matches.ends[place] - stretch.nowFrom + length;
    if (at <= stretch.after.length && endings.at[at] >= length) return true;
  }
  return false;
}

function precededInEdit(
  stretch: EditedStretch,
  edit: Edit,
  from: number
): boolean {
  if (edit.oldFrom === edit.start + edit.oldLength) return false;
  const length = from - edit.oldFrom;
  const startings = edit.startings();
  if (length > startings.longest) return false;
  for (let place = edit.first; place < edit.end; place++) {
    const at = stretch.matches.starts[place] - stretch.nowFrom - length;
    if (at >= 0 && startings.at[at] >= length) return true;
  }
  return false;
}

/**
 * A match once the stretch it is in has been edited. It is where it was if
 * the edit is after it, or as far from the end if the edit is before it,
 * wherever along a repeat the edit could be; but not beside text replaced
 * where the new text has a match with the same text beside it as far as into
 * what was replaced, which it could be. Otherwise it is the one match in the
 * edit with the same text either side of it, if just one has that text now
 * and just one had it: two that had it could each be the one that has it.
 */
function placeInStretch(
  stretch: EditedStretch,
  start: number,
  end: number
): AnchorPlace {
  const { before, after, edit, matches, nowFrom } = stretch;
  const from = start - stretch.wasFrom;
  const to = end - stretch.wasFrom;
  if (!edit) return placeAt(matches, nowFrom + from);
  if (to <= edit.start) {
    const at = nowFrom + from;
    return !edit.alongRepeat && followedInEdit(stretch, edit, to)
      ? placesAround(matches, at, at)
      : placeAt(matches, at);
  }
  if (from >= edit.lastStart + edit.oldLength) {
    const at = nowFrom + from + after.length - before.length;
    return !edit.alongRepeat && precededInEdit(stretch, edit, from)
      ? placesAround(matches, at, at)
      : placeAt(matches, at);
  }
  const place = edit.around().get(aroundOf(before, from, to));
  return place !== undefined && place >= 0
    ? { found: true, place }
    : { found: false, next: edit.first, previous: edit.end - 1 };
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
  const stretch = stretchAt(
    anchor.index,
    anchor.matches,
    index,
    matches,
    anchor.start
  );
  return "goneAt" in stretch
    ? placesAround(matches, stretch.goneAt, stretch.goneAt)
    : placeInStretch(stretch, anchor.start, anchor.end);
}

/**
 * Where each of a day's matches is once its text has changed, found again as
 * a result anchored is: its place among the matches now, or -1 if it is gone.
 * Each stretch of the day is compared once, however many matches it has.
 */
export function placesThroughEdit(
  was: DayIndex,
  wasMatches: DayMatches,
  index: DayIndex,
  matches: DayMatches
): Int32Array {
  const places = new Int32Array(wasMatches.starts.length).fill(-1);
  let stretch: EditedStretch | GoneStretch | undefined;
  for (let place = 0; place < places.length; place++) {
    const start = wasMatches.starts[place];
    if (!stretch || start >= stretch.wasTo) {
      stretch = stretchAt(was, wasMatches, index, matches, start);
    }
    if ("goneAt" in stretch) continue;
    const now = placeInStretch(stretch, start, wasMatches.ends[place]);
    if (now.found) places[place] = now.place;
  }
  return places;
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

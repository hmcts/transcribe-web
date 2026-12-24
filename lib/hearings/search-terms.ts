import { format } from "date-fns";
import { londonDate } from "@/lib/recording/hearing-date";
import type { HearingListItem } from "./types";

// DIAAT-548a, parity P-1 and P-2: what the Hearings list search matches.
//
// `normalizeSearchValue`, `buildDateSearchTerms` and `buildMeetingSearchIndex`
// are module-private in components/meetings-table/data-table.tsx (the live
// Decisions list), so they are copied here, term for term, and that file is
// not edited. Two differences from the original, both on purpose:
//   - "today", "yesterday" and the weekday are worked out in Europe/London at
//     a `now` the caller passes, so the search agrees with the date chips
//     (spec 2.3.1) and a test can fix the clock;
//   - the punctuation-stripped query is only tried when something is left of
//     it (the original treats a query such as "/" as matching every row).
// Recording rows also match their audio file names (live Recordings search,
// components/recording/jobs-table/filterable-jobs-section.tsx).
//
// This is not `normaliseCaseReference` (normalise.ts), which is stricter on
// purpose. Do not merge them.

/** The live `normalizeSearchValue`: lower-case, punctuation to space, spaces collapsed. */
export function normalizeSearchValue(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const LONDON_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

/**
 * A Date whose local fields read the London wall clock of `moment`, so that
 * date-fns `format` (which works in the browser's zone) prints London's day,
 * weekday and time. Only used to be formatted, never compared.
 */
function londonWallClock(moment: Date): Date {
  const parts: Record<string, number> = {};
  for (const part of LONDON_PARTS.formatToParts(moment)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
}

function dayBefore(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date - 1))
    .toISOString()
    .slice(0, 10);
}

/** The terms the live table gives a date (23 date formats and 4 time ones, then "today" or "yesterday"); the time ones (PPpp, p, HH:mm, h:mm a) are left out unless `withTime`. */
function termsOf(wall: Date, relative: string | null, withTime: boolean) {
  const terms = [
    format(wall, "dd/MM/yyyy"),
    format(wall, "d/M/yyyy"),
    format(wall, "dd-MM-yyyy"),
    format(wall, "d-M-yyyy"),
    format(wall, "dd.MM.yyyy"),
    format(wall, "d.M.yyyy"),
    format(wall, "yyyy-MM-dd"),
    format(wall, "dd/MM/yy"),
    format(wall, "d/M/yy"),
    format(wall, "EEEE"),
    format(wall, "EEE"),
    format(wall, "EEEE d MMMM yyyy"),
    format(wall, "EEEE d MMM yyyy"),
    format(wall, "d MMMM yyyy"),
    format(wall, "d MMM yyyy"),
    format(wall, "MMMM yyyy"),
    format(wall, "MMM yyyy"),
    format(wall, "MMMM"),
    format(wall, "MMM"),
    format(wall, "do MMMM yyyy"),
    format(wall, "do MMM yyyy"),
    format(wall, "PP"),
    format(wall, "PPPP"),
  ];
  if (withTime) {
    terms.push(
      format(wall, "PPpp"),
      format(wall, "p"),
      format(wall, "HH:mm"),
      format(wall, "h:mm a")
    );
  }
  if (relative) terms.push(relative);
  return terms;
}

function relativeWord(day: string, now: Date): "today" | "yesterday" | null {
  const today = londonDate(now);
  if (day === today) return "today";
  if (day === dayBefore(today)) return "yesterday";
  return null;
}

/**
 * The live `buildDateSearchTerms` for a moment, in London: dd/MM/yyyy and the
 * other numeric forms, weekday, month, "9 Dec 2026", the time, and "today" or
 * "yesterday" at `now`.
 */
export function buildDateSearchTerms(moment: Date, now: Date): string[] {
  return termsOf(
    londonWallClock(moment),
    relativeWord(londonDate(moment), now),
    true
  );
}

/** The same terms for a calendar day (YYYY-MM-DD) with no time of day, as a recording's hearing date. */
export function buildDaySearchTerms(day: string, now: Date): string[] {
  const [year, month, date] = day.split("-").map(Number);
  if (![year, month, date].every(Number.isFinite)) return [];
  return termsOf(
    new Date(year, month - 1, date),
    relativeWord(day, now),
    false
  );
}

function termsOfItem(item: HearingListItem, now: Date): string[] {
  const created = item.meeting?.createdDatetime
    ? new Date(item.meeting.createdDatetime)
    : null;
  if (created && !Number.isNaN(created.getTime())) {
    return buildDateSearchTerms(created, now);
  }
  return item.date ? buildDaySearchTerms(item.date, now) : [];
}

/**
 * Everything one row is searched on, lower-cased and joined: reference, party
 * (only if the data has one), the date label as shown, the exact label of a
 * dictation, the date terms, the hearing types and a recording's file names.
 * As the live index does, a value that changes when normalised is in twice.
 */
export function buildItemSearchIndex(item: HearingListItem, now: Date): string {
  const fields: (string | null | undefined)[] = [
    item.reference,
    item.party,
    item.dateLabel,
    item.meeting?.createdExactLabel,
    ...termsOfItem(item, now),
    item.hearingTypes.join(" "),
    ...(item.audioFileNames ?? []),
  ];
  return fields
    .filter((value): value is string => !!value)
    .flatMap((value) => {
      const normalised = normalizeSearchValue(value);
      return normalised && normalised !== value.toLowerCase()
        ? [value, normalised]
        : [value];
    })
    .join(" ")
    .toLowerCase();
}

// An index is rebuilt for every row on every keystroke otherwise. It only
// depends on the item and on London's day (for "today" and "yesterday").
const INDEX_CACHE = new WeakMap<
  HearingListItem,
  { today: string; index: string }
>();

function indexOf(item: HearingListItem, now: Date): string {
  const today = londonDate(now);
  const cached = INDEX_CACHE.get(item);
  if (cached && cached.today === today) return cached.index;
  const index = buildItemSearchIndex(item, now);
  INDEX_CACHE.set(item, { today, index });
  return index;
}

/** The live matching rule: the trimmed query, or its punctuation-stripped form, is in the row's index. An empty query matches everything. */
export function matchesSearch(
  item: HearingListItem,
  query: string,
  now: Date
): boolean {
  const raw = query.trim().toLowerCase();
  if (!raw) return true;
  const index = indexOf(item, now);
  if (index.includes(raw)) return true;
  const normalised = normalizeSearchValue(query);
  return normalised !== "" && index.includes(normalised);
}

import {
  formatHearingDates,
  isHearingDate,
} from "@/lib/recording/hearing-date";
import { normaliseCaseReference } from "./normalise";

// DIAAT-560c, D5: the smart match. Two sources give the same `HearingMatch`:
// the backend's `GET /api/hearing-records/matches` (`suggestionToMatch`, used
// from `match-api.ts`; hearings-15) and the client-side comparison over the
// user's recording hearings (`matchSuggestions`, the fallback when the endpoint
// is not there). Both are pure over what they are given: the caller passes the
// data (the APIs scope it by session and jurisdiction, so there is nothing to
// filter here, and this module never fetches). A match is a suggestion the
// judge confirms; nothing here links anything (D2).

/** The part of a recording hearing the match reads (a `RecordingHearing` fits). */
export interface MatchCandidate {
  row: {
    id: string;
    caseReference: string;
    hearingDate?: string;
    days?: { hearingDate?: string }[];
  };
  updatedAt: string | null;
}

export interface HearingMatch {
  id: string;
  /** The hearing's own reference, as stored. */
  reference: string;
  /** How many days it has now (a hearing with no `days` list has one). */
  dayCount: number;
  /** The first and last hearing dates among its days, when known. */
  firstDate: string | null;
  lastDate: string | null;
  updatedAt: string | null;
  /** The hearing already holds a dictation (only the endpoint knows; the client-side source says false). */
  hasDictation?: boolean;
}

/** One suggestion as `GET /api/hearing-records/matches` sends it (backend-15). */
export interface MatchSuggestion {
  hearing_id: string;
  case_reference: string;
  /** Recording days; 0 for a hearing that has a dictation or nothing yet and no recording. */
  day_count: number;
  /** One `yyyy-mm-dd` per recording day, oldest first; repeats kept. */
  day_dates: string[];
  recording_state: string;
  has_dictation: boolean;
  created_at: string | null;
}

/**
 * The endpoint's suggestion as a match. The endpoint's order (newest first) is kept by the caller;
 * `created_at` is the only time it sends, so it stands in for `updatedAt`.
 */
export function suggestionToMatch(suggestion: MatchSuggestion): HearingMatch {
  const dates = suggestion.day_dates
    .filter(isHearingDate)
    .sort((a, b) => a.localeCompare(b));
  return {
    id: suggestion.hearing_id,
    reference: suggestion.case_reference,
    dayCount: suggestion.day_count,
    firstDate: dates[0] ?? null,
    lastDate: dates[dates.length - 1] ?? null,
    updatedAt: suggestion.created_at,
    hasDictation: suggestion.has_dictation,
  };
}

function datesOf(row: MatchCandidate["row"]): string[] {
  const dates = row.days
    ? row.days.map((day) => day.hearingDate)
    : [row.hearingDate];
  return dates
    .filter((d): d is string => !!d && isHearingDate(d))
    .sort((a, b) => a.localeCompare(b));
}

function newestFirst(a: HearingMatch, b: HearingMatch): number {
  const left = a.updatedAt ? Date.parse(a.updatedAt) : Number.NaN;
  const right = b.updatedAt ? Date.parse(b.updatedAt) : Number.NaN;
  const leftKnown = !Number.isNaN(left);
  const rightKnown = !Number.isNaN(right);
  if (leftKnown && rightKnown && left !== right) return right - left;
  if (leftKnown !== rightKnown) return leftKnown ? -1 : 1;
  return a.reference.localeCompare(b.reference) || a.id.localeCompare(b.id);
}

/**
 * D5: the hearings whose case reference is the same as the one typed once both
 * are normalised (trim, case-fold, ignore spacing and punctuation). Most
 * recently updated first. An empty reference matches nothing.
 */
export function matchSuggestions(
  reference: string,
  hearings: readonly MatchCandidate[]
): HearingMatch[] {
  const wanted = normaliseCaseReference(reference);
  if (wanted === "") return [];
  return hearings
    .filter(
      (hearing) => normaliseCaseReference(hearing.row.caseReference) === wanted
    )
    .map((hearing): HearingMatch => {
      const dates = datesOf(hearing.row);
      return {
        id: hearing.row.id,
        reference: hearing.row.caseReference,
        dayCount: hearing.row.days?.length ?? 1,
        firstDate: dates[0] ?? null,
        lastDate: dates[dates.length - 1] ?? null,
        updatedAt: hearing.updatedAt,
      };
    })
    .sort(newestFirst);
}

/** "5 to 7 Dec 2026", or null when the hearing has no known date. */
export function matchDateRange(match: HearingMatch): string | null {
  if (!match.firstDate || !match.lastDate) return null;
  return formatHearingDates(match.firstDate, match.lastDate, "short");
}

/** "1 day", "3 days". */
export function dayCountLabel(count: number): string {
  return `${count} ${count === 1 ? "day" : "days"}`;
}

// ---------------------------------------------------------------------------
// Declining, remembered for that file
// ---------------------------------------------------------------------------

/** The `sessionStorage` key for a file: its name, size and last-modified time. */
export function declinedKey(file: File): string {
  return `bn:match-declined:${file.name}:${file.size}:${file.lastModified}`;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * True when the judge already said "It's a different hearing" for this file
 * with this reference (normalised). A different reference is a new question.
 * Without storage nothing is remembered and the card is shown.
 */
export function isDeclined(file: File, reference: string): boolean {
  const wanted = normaliseCaseReference(reference);
  if (wanted === "") return false;
  try {
    return storage()?.getItem(declinedKey(file)) === wanted;
  } catch {
    return false;
  }
}

/** Remember the decline for this file and reference. Never throws. */
export function markDeclined(file: File, reference: string): void {
  const wanted = normaliseCaseReference(reference);
  if (wanted === "") return;
  try {
    storage()?.setItem(declinedKey(file), wanted);
  } catch {
    // Private window or storage blocked: the page works, it just asks again.
  }
}

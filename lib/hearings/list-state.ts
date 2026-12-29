import { isInLastSevenDays, isTodayInLondon } from "./dates";
import { matchesSearch } from "./search-terms";
import { HEARING_STATUS_LABEL, STATUS_SORT_RANK } from "./status";
import type { HearingListItem, HearingStatus } from "./types";

// DIAAT-548a: the state of the Hearings list as pure functions (prototype
// P:2219-2232 `L` and `filtered`, handlers P:2279-2288). No React, no clock
// (callers pass `now`), no router. `use-list-state.ts` wraps it in a reducer.

/** Live and prototype both show five rows a page. */
export const HEARINGS_PAGE_SIZE = 5;

/** A polite announcement waits this long after the last change (A1-548). */
export const ANNOUNCEMENT_DELAY_MS = 500;

export type StatusFilter = "all" | "active" | "ready" | "issued";
export type SourceFilter = "all" | "dictation" | "recording";
export type DateChip = "all" | "today" | "week" | "pick";
export type SortKey = "ref" | "date" | "status";
export type SortDir = "asc" | "desc";

export interface ListState {
  status: StatusFilter;
  /** What the search box holds, as typed. */
  q: string;
  /** A hearing type tag; "" is every type. */
  type: string;
  source: SourceFilter;
  date: DateChip;
  /** yyyy-mm-dd, for the "Pick a date" chip; "" until one is chosen. */
  pick: string;
  sort: SortKey;
  dir: SortDir;
  /** 1-based, as asked for. Show `deriveList(...).page`, which is clamped. */
  page: number;
  /** Item keys, across pages and sorts. */
  selected: ReadonlySet<string>;
}

export function initialListState(source: SourceFilter = "all"): ListState {
  return {
    status: "all",
    q: "",
    type: "",
    source,
    date: "all",
    pick: "",
    sort: "date",
    dir: "desc",
    page: 1,
    selected: new Set(),
  };
}

// ---------------------------------------------------------------------------
// The ?type= query (shell-4's names)
// ---------------------------------------------------------------------------

/** `?type=dictation|recording` sets the Source select; anything else is "all". */
export function parseSourceParam(
  value: string | null | undefined
): SourceFilter {
  return value === "dictation" || value === "recording" ? value : "all";
}

/**
 * The query string after the Source select changes, other parameters kept:
 * "all" removes `type`. The page passes the result to `router.replace`, so a
 * click leaves no history entry. Returns "" or "?...".
 */
export function withSourceParam(search: string, source: SourceFilter): string {
  const params = new URLSearchParams(search);
  if (source === "all") params.delete("type");
  else params.set("type", source);
  const next = params.toString();
  return next ? `?${next}` : "";
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

/** "In progress" is every status except Ready to issue and Issued, so it includes Needs attention (P:2225). */
export function matchesStatus(
  status: HearingStatus,
  filter: StatusFilter
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "active":
      return status !== "ready" && status !== "issued";
    case "ready":
      return status === "ready";
    case "issued":
      return status === "issued";
  }
}

export type StatusCounts = Record<StatusFilter, number>;

/** The segment counts: over every item, never over the filtered set (P:2233). */
export function statusCounts(items: readonly HearingListItem[]): StatusCounts {
  const counts: StatusCounts = { all: 0, active: 0, ready: 0, issued: 0 };
  for (const item of items) {
    counts.all += 1;
    if (matchesStatus(item.status, "active")) counts.active += 1;
    if (item.status === "ready") counts.ready += 1;
    if (item.status === "issued") counts.issued += 1;
  }
  return counts;
}

/** The distinct hearing types across items, sorted; the control is hidden when this is empty. */
export function typeOptions(items: readonly HearingListItem[]): string[] {
  return Array.from(new Set(items.flatMap((item) => item.hearingTypes))).sort(
    (a, b) => a.localeCompare(b)
  );
}

/** The Source select is offered only while both sources have rows (D20). */
export function hasBothSources(items: readonly HearingListItem[]): boolean {
  return (
    items.some((item) => item.source === "dictation") &&
    items.some((item) => item.source === "recording")
  );
}

/**
 * A date chip. An item with no date is out for every chip except "Any date"
 * (the live table's rule); "Pick a date" with nothing picked yet filters
 * nothing (P:2223).
 */
export function matchesDate(
  item: HearingListItem,
  chip: DateChip,
  pick: string,
  now: Date
): boolean {
  switch (chip) {
    case "all":
      return true;
    case "today":
      return isTodayInLondon(item.date, now);
    case "week":
      return isInLastSevenDays(item.date, now);
    case "pick":
      return pick === "" || item.date === pick;
  }
}

export function filterItems(
  items: readonly HearingListItem[],
  state: ListState,
  now: Date
): HearingListItem[] {
  return items.filter(
    (item) =>
      matchesStatus(item.status, state.status) &&
      (state.source === "all" || item.source === state.source) &&
      (state.type === "" || item.hearingTypes.includes(state.type)) &&
      matchesDate(item, state.date, state.pick, now) &&
      matchesSearch(item, state.q, now)
  );
}

/** Whether Reset filters is offered. Sort and page are not filters. */
export function hasActiveFilter(state: ListState): boolean {
  return (
    state.status !== "all" ||
    state.q.trim() !== "" ||
    state.type !== "" ||
    state.source !== "all" ||
    state.date !== "all"
  );
}

// ---------------------------------------------------------------------------
// Sort
// ---------------------------------------------------------------------------

function timeOf(value: string | null): number {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? 0 : time;
}

// yyyy-mm-dd compares as text; no date sorts before every date.
function byDay(a: HearingListItem, b: HearingListItem): number {
  return (a.date ?? "").localeCompare(b.date ?? "");
}

function byKey(a: HearingListItem, b: HearingListItem): number {
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/**
 * Ascending comparison of a row pair by a column. The tie-breaks:
 *   ref    reference (numeric-aware), then newest date, then key;
 *   date   date, then updatedAt (the direction flips both), then key;
 *   status vocabulary order (not alphabetical), then date newest first
 *          whichever way the status runs, then key.
 */
function compare(
  key: SortKey,
  a: HearingListItem,
  b: HearingListItem
): number | null {
  switch (key) {
    case "ref":
      return (
        a.reference.localeCompare(b.reference, undefined, { numeric: true }) ||
        byDay(b, a) ||
        byKey(a, b)
      );
    case "date":
      return (
        byDay(a, b) || timeOf(a.updatedAt) - timeOf(b.updatedAt) || byKey(a, b)
      );
    case "status": {
      const rank = STATUS_SORT_RANK[a.status] - STATUS_SORT_RANK[b.status];
      return rank !== 0 ? rank : null;
    }
  }
}

export function sortItems(
  items: readonly HearingListItem[],
  sort: SortKey,
  dir: SortDir
): HearingListItem[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const order = compare(sort, a, b);
    // Status ties are not flipped by the direction.
    return order === null ? byDay(b, a) || byKey(a, b) : order * sign;
  });
}

/**
 * Clicking the sorted column flips its direction only if it is `desc` now
 * (so it goes to `asc`, and the next click goes back to `desc`); clicking
 * another column starts at `desc` (P:2283). The live Recordings table starts
 * a new column ascending; the prototype wins (spec section 6, row 24).
 */
export function nextSort(
  state: Pick<ListState, "sort" | "dir">,
  key: SortKey
): Pick<ListState, "sort" | "dir"> {
  return {
    sort: key,
    dir: state.sort === key && state.dir === "desc" ? "asc" : "desc",
  };
}

/**
 * What a screen reader hears after the sort changes: "Sorted by date, descending". The column
 * is named as its header reads, lower case (the same word as the table caption).
 */
export function sortAnnouncement(
  sort: SortKey,
  dir: SortDir,
  referenceLabel: string
): string {
  const column = sort === "ref" ? referenceLabel.toLowerCase() : sort;
  return `Sorted by ${column}, ${dir === "asc" ? "ascending" : "descending"}`;
}

// ---------------------------------------------------------------------------
// What the page shows
// ---------------------------------------------------------------------------

/** "{n} hearing(s) shown[, filtered]". */
export function announcementOf(shown: number, filtered: boolean): string {
  return `${shown} ${shown === 1 ? "hearing" : "hearings"} shown${
    filtered ? ", filtered" : ""
  }`;
}

export function pageCount(total: number, pageSize = HEARINGS_PAGE_SIZE) {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function clampPage(page: number, pages: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(1, Math.trunc(page)), pages);
}

export type PageSelection = "none" | "some" | "all";

export interface DerivedList {
  /** Every row that passed the filters, sorted, across pages. */
  results: HearingListItem[];
  /** The rows of the current page. */
  pageItems: HearingListItem[];
  total: number;
  /** All items, whatever the filters. */
  overall: number;
  page: number;
  pages: number;
  counts: StatusCounts;
  typeOptions: string[];
  showTypeFilter: boolean;
  showSourceFilter: boolean;
  filtered: boolean;
  announcement: string;
  /** Selected keys that are still in the data. */
  selected: ReadonlySet<string>;
  /** The header checkbox: it covers the current page only. */
  pageSelection: PageSelection;
}

export function deriveList(
  items: readonly HearingListItem[],
  state: ListState,
  now: Date,
  pageSize = HEARINGS_PAGE_SIZE
): DerivedList {
  const results = sortItems(
    filterItems(items, state, now),
    state.sort,
    state.dir
  );
  const pages = pageCount(results.length, pageSize);
  const page = clampPage(state.page, pages);
  const pageItems = results.slice((page - 1) * pageSize, page * pageSize);
  const options = typeOptions(items);
  const filtered = hasActiveFilter(state);

  // A row that has gone from the data (deleted, or refreshed away) cannot
  // stay selected, or a bulk action would name something nobody can see.
  const present = new Set(items.map((item) => item.key));
  const selected = new Set(
    [...state.selected].filter((key) => present.has(key))
  );
  const onPage = pageItems.filter((item) => selected.has(item.key)).length;

  return {
    results,
    pageItems,
    total: results.length,
    overall: items.length,
    page,
    pages,
    counts: statusCounts(items),
    typeOptions: options,
    showTypeFilter: options.length > 0,
    showSourceFilter: hasBothSources(items),
    filtered,
    announcement: announcementOf(results.length, filtered),
    selected,
    pageSelection:
      onPage === 0 ? "none" : onPage === pageItems.length ? "all" : "some",
  };
}

/** The label a status segment carries, from the one vocabulary (never the key). */
export function statusSegmentLabel(filter: StatusFilter): string {
  switch (filter) {
    case "all":
      return "All";
    case "active":
      return "In progress";
    case "ready":
      return HEARING_STATUS_LABEL.ready;
    case "issued":
      return HEARING_STATUS_LABEL.issued;
  }
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export type ListAction =
  | { type: "status"; value: StatusFilter }
  | { type: "query"; value: string }
  | { type: "hearingType"; value: string }
  | { type: "source"; value: SourceFilter }
  | { type: "date"; value: DateChip }
  | { type: "pick"; value: string }
  | { type: "sort"; key: SortKey }
  | { type: "page"; page: number }
  | { type: "reset" }
  | { type: "toggle"; key: string; checked?: boolean }
  | { type: "selectPage"; keys: readonly string[]; checked: boolean }
  | { type: "deselect"; keys: readonly string[] }
  | { type: "clearSelection" };

const NO_SELECTION: ReadonlySet<string> = new Set();

/**
 * Any change to a filter or to the search starts again at page 1 and clears
 * the selection (A1-548: "selection is cleared when filters change"; the
 * prototype forgets search, which would let a judge bulk-delete rows that
 * are no longer on screen, SD-hearings-3). Setting a filter to the value it
 * already has changes nothing. Sort and page keep the selection.
 */
function filtered(state: ListState, change: Partial<ListState>): ListState {
  const changes = (Object.keys(change) as (keyof ListState)[]).some(
    (key) => state[key] !== change[key]
  );
  if (!changes) return state;
  return { ...state, ...change, page: 1, selected: NO_SELECTION };
}

export function listReducer(state: ListState, action: ListAction): ListState {
  switch (action.type) {
    case "status":
      return filtered(state, { status: action.value });
    case "query":
      return filtered(state, { q: action.value });
    case "hearingType":
      return filtered(state, { type: action.value });
    case "source":
      return filtered(state, { source: action.value });
    case "date":
      return filtered(state, { date: action.value });
    case "pick":
      return filtered(state, { pick: action.value });
    case "reset":
      return filtered(state, {
        status: "all",
        q: "",
        type: "",
        source: "all",
        date: "all",
        pick: "",
      });
    case "sort":
      return { ...state, ...nextSort(state, action.key) };
    case "page":
      return { ...state, page: Math.max(1, clampPage(action.page, Infinity)) };
    case "toggle": {
      const selected = new Set(state.selected);
      const on = action.checked ?? !selected.has(action.key);
      if (on) selected.add(action.key);
      else selected.delete(action.key);
      return { ...state, selected };
    }
    case "selectPage": {
      // "Select all" is the rows on the page, never the whole result.
      const selected = new Set(state.selected);
      for (const key of action.keys) {
        if (action.checked) selected.add(key);
        else selected.delete(key);
      }
      return { ...state, selected };
    }
    case "deselect": {
      const selected = new Set(state.selected);
      for (const key of action.keys) selected.delete(key);
      return { ...state, selected };
    }
    case "clearSelection":
      return state.selected.size === 0
        ? state
        : { ...state, selected: NO_SELECTION };
  }
}

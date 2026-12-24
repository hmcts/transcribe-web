"use client";

import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import {
  ANNOUNCEMENT_DELAY_MS,
  type DateChip,
  type DerivedList,
  deriveList,
  initialListState,
  type ListState,
  listReducer,
  type SortKey,
  type SourceFilter,
  type StatusFilter,
} from "./list-state";
import type { HearingListItem } from "./types";

// DIAAT-548a: the Hearings list's state as a hook. The rules are in
// list-state.ts; this only holds them in a reducer, reads the clock, and
// holds back the announcement.

/** A value that follows `value` only after it has been still for `delay` ms. The first value is immediate. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return;
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, settled, delay]);
  return settled;
}

export interface UseListStateOptions {
  /** From `?type=`; use `parseSourceParam`. */
  initialSource?: SourceFilter;
  /**
   * What "today" is. Left out, it is the time `items` last changed (the list
   * refreshes on a poll and when the tab is shown again, which is often
   * enough for the date chips).
   */
  now?: Date;
}

export interface ListStateApi extends DerivedList {
  state: ListState;
  /** For the polite status line: debounced, so one announcement, not one per keystroke. */
  announcement: string;
  /**
   * "{n} selected" for the polite status line, debounced like `announcement`
   * (hearings-7). Empty when nothing is selected: the bar going away is not
   * announced, and focus is not moved.
   */
  selectionAnnouncement: string;
  setStatus: (value: StatusFilter) => void;
  setQuery: (value: string) => void;
  setHearingType: (value: string) => void;
  /** Also write the new value back with `router.replace(withSourceParam(...))`. */
  setSource: (value: SourceFilter) => void;
  setDate: (value: DateChip) => void;
  setPick: (value: string) => void;
  toggleSort: (key: SortKey) => void;
  setPage: (page: number) => void;
  resetFilters: () => void;
  toggleSelected: (key: string, checked?: boolean) => void;
  /** The header checkbox: the rows on the current page only. */
  selectPage: (checked: boolean) => void;
  /** Drop rows from the selection, such as the ones just deleted. */
  deselect: (keys: readonly string[]) => void;
  clearSelection: () => void;
}

export function useListState(
  items: readonly HearingListItem[],
  options: UseListStateOptions = {}
): ListStateApi {
  const [state, dispatch] = useReducer(
    listReducer,
    options.initialSource,
    initialListState
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new `items` is the signal to read the clock again
  const clock = useMemo(() => new Date(), [items]);
  const now = options.now ?? clock;
  const derived = useMemo(
    () => deriveList(items, state, now),
    [items, state, now]
  );
  const announcement = useSettled(derived.announcement, ANNOUNCEMENT_DELAY_MS);

  const selectionAnnouncement = useSettled(
    derived.selected.size > 0 ? `${derived.selected.size} selected` : "",
    ANNOUNCEMENT_DELAY_MS
  );

  const pageKeys = derived.pageItems.map((item) => item.key).join("\n");
  const selectPage = useCallback(
    (checked: boolean) =>
      dispatch({
        type: "selectPage",
        keys: pageKeys === "" ? [] : pageKeys.split("\n"),
        checked,
      }),
    [pageKeys]
  );

  return {
    ...derived,
    state,
    announcement,
    selectionAnnouncement,
    setStatus: useCallback((value) => dispatch({ type: "status", value }), []),
    setQuery: useCallback((value) => dispatch({ type: "query", value }), []),
    setHearingType: useCallback(
      (value) => dispatch({ type: "hearingType", value }),
      []
    ),
    setSource: useCallback((value) => dispatch({ type: "source", value }), []),
    setDate: useCallback((value) => dispatch({ type: "date", value }), []),
    setPick: useCallback((value) => dispatch({ type: "pick", value }), []),
    toggleSort: useCallback((key) => dispatch({ type: "sort", key }), []),
    setPage: useCallback((page) => dispatch({ type: "page", page }), []),
    resetFilters: useCallback(() => dispatch({ type: "reset" }), []),
    toggleSelected: useCallback(
      (key, checked) => dispatch({ type: "toggle", key, checked }),
      []
    ),
    selectPage,
    deselect: useCallback((keys) => dispatch({ type: "deselect", keys }), []),
    clearSelection: useCallback(() => dispatch({ type: "clearSelection" }), []),
  };
}

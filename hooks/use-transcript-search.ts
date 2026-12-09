"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { hasTranscript, isInFlight } from "@/lib/recording/hearing-days";
import {
  type DayIndex,
  type DayMatches,
  hitAt,
  indexDay,
  marksBySection,
  NO_MATCHES,
  type SearchHit,
  type SectionMarks,
  searchDay,
  searchPattern,
} from "@/lib/recording/transcript-search";
import type {
  HearingDay,
  TranscriptionJob,
  TranscriptSegment,
} from "@/lib/recording/types";

// A day fetched only for a search is kept whole, so showing it needs no second
// download (and no second "Transcript viewed"), for this many days; beyond
// that only its index is kept, which is a tenth of the size.
export const DAYS_KEPT_WHOLE = 5;

const indexes = new WeakMap<readonly TranscriptSegment[], DayIndex>();
const matchesFound = new WeakMap<
  DayIndex,
  { source: string; matches: DayMatches }
>();

function indexOf(dayId: string, segments: readonly TranscriptSegment[]) {
  let index = indexes.get(segments);
  if (!index) {
    index = indexDay(dayId, segments);
    indexes.set(segments, index);
  }
  return index;
}

function matchesIn(index: DayIndex, pattern: RegExp): DayMatches {
  const found = matchesFound.get(index);
  if (found?.source === pattern.source) return found.matches;
  const matches = searchDay(index, pattern);
  matchesFound.set(index, { source: pattern.source, matches });
  return matches;
}

interface FetchedDay {
  index: DayIndex;
  job?: TranscriptionJob;
}

function keptAs(
  fetched: ReadonlyMap<string, FetchedDay>,
  dayId: string,
  index: DayIndex,
  job: TranscriptionJob
): FetchedDay {
  const kept = [...fetched].filter(([id, day]) => id !== dayId && day.job);
  return { index, job: kept.length < DAYS_KEPT_WHOLE ? job : undefined };
}

/** A result by its place in its day, which stays put while other days join. */
interface ResultPlace {
  dayId: string;
  start: number;
}

export interface TranscriptSearch {
  // As typed; null with no search.
  query: string | null;
  // False when the query has too few letters or digits to search for.
  valid: boolean;
  total: number;
  // Every day that can be searched has been.
  complete: boolean;
  current: number | null;
  searched: number;
  searchable: number;
  searchingDayId: string | undefined;
  failedDayIds: readonly string[];
  inFlightDayIds: readonly string[];
  search: (query: string) => void;
  clear: () => void;
  retry: (dayId: string) => void;
  hit: (place: number) => SearchHit;
  choose: (place: number) => SearchHit;
  marksFor: (dayId: string) => ReadonlyMap<string, SectionMarks> | undefined;
  // A day fetched for the search, handed over to be shown.
  takeJob: (dayId: string) => TranscriptionJob | undefined;
  // A day no longer shown, handed back: kept as a day fetched for the search.
  keepJob: (job: TranscriptionJob) => void;
}

export function useTranscriptSearch(
  days: readonly HearingDay[]
): TranscriptSearch {
  const [query, setQuery] = useState<string | null>(null);
  const [fetched, setFetched] = useState<ReadonlyMap<string, FetchedDay>>(
    () => new Map()
  );
  const fetchedRef = useRef(fetched);
  fetchedRef.current = fetched;
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [currentPlace, setCurrentPlace] = useState<ResultPlace | null>(null);

  const pattern = useMemo(
    () => (query === null ? null : searchPattern(query)),
    [query]
  );

  // Indexed at the first search, not when a day loads: most views never search.
  const dayIndexes = useMemo(
    () =>
      days.map((day) =>
        pattern === null
          ? undefined
          : hasTranscript(day)
            ? indexOf(day.id, day.segments)
            : fetched.get(day.id)?.index
      ),
    [days, fetched, pattern]
  );

  const dayMatches = useMemo(
    () =>
      dayIndexes.map((index) =>
        index && pattern ? matchesIn(index, pattern) : NO_MATCHES
      ),
    [dayIndexes, pattern]
  );

  const firstPlaces = useMemo(() => {
    const firsts: number[] = [];
    let total = 0;
    for (const matches of dayMatches) {
      firsts.push(total);
      total += matches.starts.length;
    }
    firsts.push(total);
    return firsts;
  }, [dayMatches]);
  const total = firstPlaces[firstPlaces.length - 1];

  const toFetch = pattern
    ? days.find(
        (day) =>
          day.status === "COMPLETED" &&
          !hasTranscript(day) &&
          !fetched.has(day.id) &&
          !failed.has(day.id)
      )?.id
    : undefined;

  useEffect(() => {
    if (!toFetch) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await recordingFetch(apiPath(`/api/jobs/${toFetch}`), {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Transcript load failed: ${response.status}`);
        }
        const body = await response.json();
        const job = body?.job as TranscriptionJob | undefined;
        if (!job) throw new Error("Transcript load failed: no job");
        const index = indexOf(toFetch, job.segments ?? []);
        if (controller.signal.aborted) return;
        setFetched((current) =>
          new Map(current).set(toFetch, keptAs(current, toFetch, index, job))
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Failed to search a day's transcript", err);
        setFailed((ids) => new Set(ids).add(toFetch));
      }
    })();
    return () => controller.abort();
  }, [toFetch]);

  const placeOf = useCallback(
    (result: ResultPlace | null): number | null => {
      if (!result) return null;
      const day = days.findIndex((d) => d.id === result.dayId);
      if (day === -1) return null;
      const starts = dayMatches[day].starts;
      let low = 0;
      let high = starts.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (starts[middle] < result.start) low = middle + 1;
        else high = middle;
      }
      return low < starts.length ? firstPlaces[day] + low : null;
    },
    [days, dayMatches, firstPlaces]
  );
  const current = placeOf(currentPlace);

  const dayAt = useCallback(
    (place: number) => {
      let day = 0;
      while (firstPlaces[day + 1] <= place) day += 1;
      return day;
    },
    [firstPlaces]
  );

  const hit = useCallback(
    (place: number) => {
      const day = dayAt(place);
      return hitAt(
        dayIndexes[day] as DayIndex,
        dayMatches[day],
        place - firstPlaces[day]
      );
    },
    [dayAt, dayIndexes, dayMatches, firstPlaces]
  );

  const choose = useCallback(
    (place: number) => {
      const day = dayAt(place);
      setCurrentPlace({
        dayId: days[day].id,
        start: dayMatches[day].starts[place - firstPlaces[day]],
      });
      return hit(place);
    },
    [dayAt, days, dayMatches, firstPlaces, hit]
  );

  const marks = useMemo(() => {
    const byDay = new Map<string, ReadonlyMap<string, SectionMarks>>();
    days.forEach((day, place) => {
      const index = dayIndexes[place];
      if (!hasTranscript(day) || !index || !pattern) return;
      const currentHere =
        current !== null && dayAt(current) === place
          ? current - firstPlaces[place]
          : undefined;
      byDay.set(day.id, marksBySection(index, dayMatches[place], currentHere));
    });
    return byDay;
  }, [days, dayIndexes, dayMatches, pattern, current, dayAt, firstPlaces]);

  const search = useCallback((next: string) => {
    setQuery(next);
    setCurrentPlace(null);
    setFailed(new Set());
  }, []);

  const clear = useCallback(() => {
    setQuery(null);
    setCurrentPlace(null);
    setFailed(new Set());
  }, []);

  const retry = useCallback((dayId: string) => {
    setFailed((ids) => {
      const next = new Set(ids);
      next.delete(dayId);
      return next;
    });
  }, []);

  const takeJob = useCallback((dayId: string) => {
    const job = fetchedRef.current.get(dayId)?.job;
    if (job) {
      setFetched((current) => {
        const day = current.get(dayId);
        return day?.job
          ? new Map(current).set(dayId, { index: day.index })
          : current;
      });
    }
    return job;
  }, []);

  const keepJob = useCallback((job: TranscriptionJob) => {
    const index = indexOf(job.id, job.segments ?? []);
    setFetched((current) =>
      new Map(current).set(job.id, keptAs(current, job.id, index, job))
    );
  }, []);

  return {
    query,
    valid: pattern !== null,
    total,
    complete: pattern !== null && toFetch === undefined,
    current,
    searched: days.filter(
      (day, place) => day.status === "COMPLETED" && dayIndexes[place]
    ).length,
    searchable: days.filter((day) => day.status === "COMPLETED").length,
    searchingDayId: toFetch,
    failedDayIds: days.filter((day) => failed.has(day.id)).map((d) => d.id),
    inFlightDayIds: pattern ? days.filter(isInFlight).map((day) => day.id) : [],
    search,
    clear,
    retry,
    hit,
    choose,
    marksFor: (dayId) => marks.get(dayId),
    takeJob,
    keepJob,
  };
}

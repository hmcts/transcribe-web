"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { hasTranscript, isInFlight } from "@/lib/recording/hearing-days";
import {
  anchorAt,
  type DayIndex,
  type DayMatches,
  hitAt,
  indexDay,
  marksBySection,
  NO_MATCHES,
  placeInDay,
  placeOfAnchor,
  type ResultAnchor,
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
// download (and no second "Transcript viewed"), for this many days and for the
// day in the player, which the page waits for; beyond that only its index is
// kept, which is a tenth of the size.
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
  job: TranscriptionJob,
  forPlayer: boolean
): FetchedDay {
  const kept = [...fetched].filter(([id, day]) => id !== dayId && day.job);
  return {
    index,
    job: forPlayer || kept.length < DAYS_KEPT_WHOLE ? job : undefined,
  };
}

/** A result by its place in its day, which stays put while other days join. */
interface ResultPlace {
  dayId: string;
  anchor: ResultAnchor;
}

export function resultKey(hit: SearchHit): string {
  return `${hit.dayId}:${hit.sectionId}:${hit.inSection}`;
}

export interface TranscriptSearch {
  query: string | null;
  valid: boolean;
  total: number;
  complete: boolean;
  current: number | null;
  searchingDayId: string | undefined;
  failedDayIds: readonly string[];
  inFlightDayIds: readonly string[];
  search: (query: string) => void;
  clear: () => void;
  retry: (dayId: string) => void;
  hit: (place: number) => SearchHit;
  placeOf: (key: string) => number | null;
  choose: (place: number) => SearchHit;
  stepTo: (by: 1 | -1) => number;
  marksFor: (dayId: string) => ReadonlyMap<string, SectionMarks> | undefined;
  takeJob: (dayId: string) => TranscriptionJob | undefined;
  keepJob: (job: TranscriptionJob) => void;
}

export function useTranscriptSearch(
  days: readonly HearingDay[],
  pageLoadingDayIds: ReadonlySet<string>,
  pageLoadedDayIds: ReadonlySet<string>,
  dayInPlayer: string
): TranscriptSearch {
  const [query, setQuery] = useState<string | null>(null);
  const [fetched, setFetched] = useState<ReadonlyMap<string, FetchedDay>>(
    () => new Map()
  );
  const fetchedRef = useRef(fetched);
  fetchedRef.current = fetched;
  const dayInPlayerRef = useRef(dayInPlayer);
  dayInPlayerRef.current = dayInPlayer;
  const [downloading, setDownloading] = useState<string | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [currentPlace, setCurrentPlace] = useState<ResultPlace | null>(null);

  const pattern = useMemo(
    () => (query === null ? null : searchPattern(query)),
    [query]
  );

  // Indexed at the first search, not when a day loads: most views never search.
  // A day the page has loaded without segments has an empty transcript.
  const dayIndexes = useMemo(
    () =>
      days.map((day) =>
        pattern === null
          ? undefined
          : hasTranscript(day)
            ? indexOf(day.id, day.segments)
            : (fetched.get(day.id)?.index ??
              (pageLoadedDayIds.has(day.id) ? indexDay(day.id, []) : undefined))
      ),
    [days, fetched, pageLoadedDayIds, pattern]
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

  // A day the page is loading is searched once it has it: fetched by both, it
  // would be downloaded, and audited as viewed, twice. So is a day being
  // downloaded, whatever the search does meanwhile: the API audits a read the
  // browser stops.
  const toFetch =
    downloading ??
    (pattern
      ? days.find(
          (day) =>
            day.status === "COMPLETED" &&
            !hasTranscript(day) &&
            !pageLoadingDayIds.has(day.id) &&
            !pageLoadedDayIds.has(day.id) &&
            !fetched.has(day.id) &&
            !failed.has(day.id)
        )?.id
      : undefined);
  const complete =
    pattern !== null &&
    days.every(
      (day, place) =>
        day.status !== "COMPLETED" ||
        dayIndexes[place] !== undefined ||
        failed.has(day.id)
    );

  useEffect(() => {
    if (!toFetch) return;
    setDownloading(toFetch);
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
        const forPlayer = toFetch === dayInPlayerRef.current;
        setFetched((current) =>
          new Map(current).set(
            toFetch,
            keptAs(current, toFetch, index, job, forPlayer)
          )
        );
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error("Failed to search a day's transcript", err);
        setFailed((ids) => new Set(ids).add(toFetch));
      }
      setDownloading(null);
    })();
    return () => controller.abort();
  }, [toFetch]);

  // The result gone to or, once an edit has taken it away, the places Next
  // and Previous go on to.
  const { current, nextFrom, previousFrom } = useMemo((): {
    current: number | null;
    nextFrom: number | null;
    previousFrom: number | null;
  } => {
    const day = currentPlace
      ? days.findIndex((d) => d.id === currentPlace.dayId)
      : -1;
    const index = dayIndexes[day];
    if (!currentPlace || !index) {
      return { current: null, nextFrom: null, previousFrom: null };
    }
    const anchored = placeOfAnchor(index, dayMatches[day], currentPlace.anchor);
    const first = firstPlaces[day];
    return anchored.found
      ? { current: first + anchored.place, nextFrom: null, previousFrom: null }
      : {
          current: null,
          nextFrom: first + anchored.next,
          previousFrom: first + anchored.previous,
        };
  }, [currentPlace, days, dayIndexes, dayMatches, firstPlaces]);

  // Each edit is measured from the text the last one left, so that a result
  // kept through one edit to its section is kept through the next. This can
  // run after the judge has gone to another result, which then stands.
  useEffect(() => {
    if (current === null || !currentPlace) return;
    const day = days.findIndex((d) => d.id === currentPlace.dayId);
    const index = dayIndexes[day] as DayIndex;
    if (index !== currentPlace.anchor.index) {
      const anchored = {
        dayId: currentPlace.dayId,
        anchor: anchorAt(index, dayMatches[day], current - firstPlaces[day]),
      };
      setCurrentPlace((place) => (place === currentPlace ? anchored : place));
    }
  }, [current, currentPlace, days, dayIndexes, dayMatches, firstPlaces]);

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

  const placeOf = useCallback(
    (key: string) => {
      const day = days.findIndex((d) => key.startsWith(`${d.id}:`));
      const index = dayIndexes[day];
      if (!index) return null;
      const inDay = key.slice(index.dayId.length + 1);
      const sectionEnd = inDay.lastIndexOf(":");
      const place = placeInDay(
        index,
        dayMatches[day],
        inDay.slice(0, sectionEnd),
        Number(inDay.slice(sectionEnd + 1))
      );
      return place < 0 ? null : firstPlaces[day] + place;
    },
    [days, dayIndexes, dayMatches, firstPlaces]
  );

  const choose = useCallback(
    (place: number) => {
      const day = dayAt(place);
      setCurrentPlace({
        dayId: days[day].id,
        anchor: anchorAt(
          dayIndexes[day] as DayIndex,
          dayMatches[day],
          place - firstPlaces[day]
        ),
      });
      return hit(place);
    },
    [dayAt, days, dayIndexes, dayMatches, firstPlaces, hit]
  );

  // With no current result, Next and Previous go on from where the last one
  // was or, with none, to the first and the last.
  const stepTo = useCallback(
    (by: 1 | -1) => {
      const to =
        current !== null
          ? current + by
          : by === 1
            ? (nextFrom ?? 0)
            : (previousFrom ?? -1);
      return (to + total) % total;
    },
    [current, nextFrom, previousFrom, total]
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

  // The page lets days go as it moves the player to another, before the move
  // reaches this hook: the player's day here can be the one let go.
  const keepJob = useCallback((job: TranscriptionJob) => {
    const index = indexOf(job.id, job.segments ?? []);
    setFetched((current) =>
      new Map(current).set(job.id, keptAs(current, job.id, index, job, false))
    );
  }, []);

  return {
    query,
    valid: pattern !== null,
    total,
    complete,
    current,
    searchingDayId: toFetch,
    failedDayIds: days
      .filter((day, place) => failed.has(day.id) && !dayIndexes[place])
      .map((day) => day.id),
    inFlightDayIds: pattern ? days.filter(isInFlight).map((day) => day.id) : [],
    search,
    clear,
    retry,
    hit,
    placeOf,
    choose,
    stepTo,
    marksFor: (dayId) => marks.get(dayId),
    takeJob,
    keepJob,
  };
}

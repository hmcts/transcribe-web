"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { hearingRow, isInFlight } from "@/lib/recording/hearing-rows";
import type { HearingSummary } from "@/lib/recording/types";
import type { RecordingHearing } from "./list-model";

// DIAAT-548a: the recording half of the list. The logic of `fetchJobs`,
// `refresh` and the polling of app/recording/page.tsx, moved without
// changing it: that page is not edited here and keeps its own copy until the
// cutover unit retires it.

export const RECORDING_POLL_INTERVAL_MS = 5000;

/** One row per hearing with at least one day (the live filter), as the live page loads them. */
export async function fetchRecordingHearings(): Promise<RecordingHearing[]> {
  const response = await recordingFetch(apiPath("/api/hearings"), {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Failed to load hearings: ${response.status}`);
  }
  const body = await response.json();
  return (body.hearings as HearingSummary[])
    .filter((hearing) => hearing.days.length > 0)
    .map((hearing) => ({
      row: hearingRow(hearing),
      updatedAt: hearing.updatedAt ?? null,
    }));
}

export interface RecordingHearings {
  hearings: RecordingHearing[];
  /** True until the first load has finished (never true while not enabled). */
  loading: boolean;
  /** The last load failed. The rows of the last good load are kept. */
  error: boolean;
  refresh: () => Promise<void>;
}

/**
 * Loads the user's recording hearings, and polls every 5 seconds while some
 * row is still in flight (and only then). `enabled` false fetches nothing
 * and clears the rows, so a global consumer (the palette) costs nothing while closed.
 */
export function useRecordingHearings(enabled = true): RecordingHearings {
  const [hearings, setHearings] = useState<RecordingHearing[]>([]);
  // "Loaded once": loading is derived from it, so the first render after the hook is enabled
  // already says loading (a state set in an effect would leave one render that says it is not).
  const [settled, setSettled] = useState(false);
  const [error, setError] = useState(false);
  // Read inside the interval tick, so one interval lives as long as the hook
  // is enabled instead of being recreated on every update.
  const hearingsRef = useRef(hearings);
  hearingsRef.current = hearings;
  // A load that started before the hook was disabled or unmounted is ignored.
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const mine = generation.current;
    try {
      const loaded = await fetchRecordingHearings();
      if (mine !== generation.current) return;
      setHearings(loaded);
      setError(false);
    } catch (failure) {
      if (mine !== generation.current) return;
      console.error(failure);
      setError(true);
    } finally {
      if (mine === generation.current) setSettled(true);
    }
  }, [enabled]);

  useEffect(() => {
    generation.current += 1;
    if (!enabled) {
      setHearings([]);
      setError(false);
      setSettled(false);
      return;
    }
    setSettled(false);
    void refresh();
    return () => {
      generation.current += 1;
    };
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      if (hearingsRef.current.some((hearing) => isInFlight(hearing.row))) {
        void refresh();
      }
    }, RECORDING_POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [enabled, refresh]);

  return { hearings, loading: enabled && !settled, error, refresh };
}

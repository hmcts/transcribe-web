"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AskSource } from "@/lib/ask/answer";

// DIAAT-545 (AC 7.1.3): "go to this moment and play", from a tab that is not the Transcript tab.
//
// The Transcript tab is mounted only while it is selected, so the Decision tab cannot reach its
// player (`TranscriptHandle` exists only while the tab is open). A quote's time button therefore
// leaves a request here, in the workspace shell, and goes to the Transcript tab; the tab takes the
// request when it is ready (or at once if it is already open) and plays from there.
//
// A request nothing picked up within `MOMENT_TTL_MS` is dropped, so a time button pressed where the
// Transcript tab never opened cannot start the audio later, when the judge opens the tab for another
// reason. Once the Transcript tab has opened it holds the request (`hold`) for as long as it stays
// open, so a big hearing that takes longer than that to load still plays; leaving the tab drops it.

/** How long a request waits for the Transcript tab to open. */
export const MOMENT_TTL_MS = 15_000;

/** Said when the quote's day is no longer in the hearing (its recording was deleted). TODO(content): wording. */
export const MOMENT_DAY_GONE =
  "That recording is no longer part of this hearing, so it cannot be played.";

/** Said when the audio did not start (the browser refused, or that day's audio failed). TODO(content): wording. */
export const MOMENT_PLAY_FAILED =
  "The recording could not be played. Press the time in the decision to try again.";

/** One moment of one day's recording: a quote of the decision. */
export interface QuoteMoment {
  /** The recording's (the day's) job id. */
  jobId: string;
  /** Seconds from the start of that recording. */
  time: number;
  /** What is said to assistive technology when playing starts, e.g. "Playing Ms Okafor at 13:49". */
  announce: string;
}

/** A passage an answer of Ask names (DIAAT-535): shown and marked, and played if asked. */
export interface PassageMoment {
  passage: AskSource;
  play: boolean;
}

export type Moment = QuoteMoment | PassageMoment;

export type PendingMoment = Moment & {
  /** Different for every request, so the same moment asked for twice plays twice. */
  id: number;
};

export interface PlayMomentValue {
  pending: PendingMoment | null;
  /** Ask for a moment to be played. The latest request wins. */
  request: (moment: Moment) => void;
  /** Take the request: it is cleared and returned; null when it is gone, replaced or already taken. */
  take: (id: number) => PendingMoment | null;
  /**
   * The Transcript tab has opened and is waiting for its hearing: keep the request until it is taken.
   * Returns the release to call when the tab goes (a request still there then runs out as usual).
   */
  hold: (id: number) => () => void;
}

const PlayMomentContext = createContext<PlayMomentValue | null>(null);

/** The workspace's play-a-moment requests, or null outside a workspace. */
export function usePlayMoment(): PlayMomentValue | null {
  return useContext(PlayMomentContext);
}

export function PlayMomentProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingMoment | null>(null);
  const counter = useRef(0);
  const pendingRef = useRef<PendingMoment | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const drop = useCallback(
    (id: number) => {
      if (pendingRef.current?.id !== id) return;
      stopTimer();
      pendingRef.current = null;
      setPending(null);
    },
    [stopTimer]
  );

  const arm = useCallback(
    (id: number) => {
      stopTimer();
      timer.current = setTimeout(() => drop(id), MOMENT_TTL_MS);
    },
    [drop, stopTimer]
  );

  const request = useCallback(
    (moment: Moment) => {
      counter.current += 1;
      const next = { ...moment, id: counter.current };
      pendingRef.current = next;
      setPending(next);
      arm(next.id);
    },
    [arm]
  );

  const take = useCallback(
    (id: number) => {
      const held = pendingRef.current;
      if (!held || held.id !== id) return null;
      stopTimer();
      pendingRef.current = null;
      setPending(null);
      return held;
    },
    [stopTimer]
  );

  const hold = useCallback(
    (id: number) => {
      if (pendingRef.current?.id === id) stopTimer();
      return () => {
        if (pendingRef.current?.id === id) arm(id);
      };
    },
    [arm, stopTimer]
  );

  useEffect(() => stopTimer, [stopTimer]);

  const value = useMemo(
    () => ({ pending, request, take, hold }),
    [pending, request, take, hold]
  );
  return (
    <PlayMomentContext.Provider value={value}>
      {children}
    </PlayMomentContext.Provider>
  );
}

"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { HearingDay } from "@/lib/recording/types";

/**
 * What the Transcript tab lets the rest of the workspace do with it (DIAAT-557). The About this
 * recording drawer (workspace-8: accuracy, baseline upload, words to check) and the History
 * drawer live in the shell, outside the tab, but the work they trigger belongs to the tab: a
 * baseline upload goes through the tab's one-at-a-time request queue, a word to check or a "Go to"
 * is jumped to through the tab's player, and an open History reads again when a change is
 * answered.
 *
 * (Workspace-8 reads it: `components/workspace/transcript/about-recording-drawer.tsx` and
 * `components/workspace/history-drawer.tsx`.)
 *
 * Like the workspace extras it is published while the tab is mounted and gone with it; it has a
 * context of its own so that publishing it never replaces what the extras hold.
 */
export interface TranscriptHandle {
  /** The day the player (and so the About drawer) is on. */
  activeDayId: string;
  /** The raw upload of a baseline transcript for a day, queued with the page's other changes. */
  uploadBaseline: (dayId: string, file: File) => Promise<void>;
  /**
   * Renames a speaker on a day, through one of the speaker's passages and for every passage of
   * that speaker on that day (DIAAT-428: a speaker's name is per day, so this never reaches
   * another day). Queued with the page's other changes.
   */
  renameSpeaker: (
    dayId: string,
    segmentId: string,
    name: string
  ) => Promise<void>;
  /** Moves the player to `time` on a day and scrolls its passage into view (a word to check). */
  seekAndScrollToSegment: (day: HearingDay, time: number) => void;
  /** How many changes the API has answered (made or refused): an open History reads again. */
  changesAnswered: number;
}

const HandleContext = createContext<TranscriptHandle | null>(null);
const SetHandleContext = createContext<
  (handle: TranscriptHandle | null) => void
>(() => undefined);

/** The Transcript tab's handle, or null when that tab is not open. */
export function useTranscriptHandle(): TranscriptHandle | null {
  return useContext(HandleContext);
}

/** Holds the handle the Transcript tab publishes (`useProvideTranscriptHandle`). */
export function TranscriptHandleProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [handle, setHandle] = useState<TranscriptHandle | null>(null);
  const set = useCallback(
    (next: TranscriptHandle | null) => setHandle(next),
    []
  );
  const value = useMemo(() => handle, [handle]);
  return (
    <SetHandleContext.Provider value={set}>
      <HandleContext.Provider value={value}>{children}</HandleContext.Provider>
    </SetHandleContext.Provider>
  );
}

/**
 * Publish `handle` while the caller is mounted, and clear it when it goes. `handle` must be
 * memoised. With no provider around it, publishing does nothing.
 */
export function useProvideTranscriptHandle(handle: TranscriptHandle): void {
  const set = useContext(SetHandleContext);
  useEffect(() => {
    set(handle);
    return () => set(null);
  }, [handle, set]);
}

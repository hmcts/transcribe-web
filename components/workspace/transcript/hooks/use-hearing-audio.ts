"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { probeForRefusal } from "@/lib/access/refusals";
import { apiPath } from "@/lib/recording/base-path";
import { withTabJurisdiction } from "@/lib/recording/browser-fetch";

// Persists the reader's audio/transcript sync-highlight preference (DIAAT-246)
// across visits and page reloads.
export const SYNC_HIGHLIGHT_STORAGE_KEY = "batch:syncHighlight";

// play() returns a promise that can reject (e.g. a pause() interrupts it, or
// the browser blocks autoplay, as it may when playing on from a result once
// its audio loads: the player then shows paused) — the "error" listener
// already handles genuine load failures, so this just avoids an unhandled
// rejection showing up in the console.
//
// It says whether playing started: a quote's time button announces "Playing ..." only if it did.
export function startPlaying(audio: HTMLAudioElement): Promise<boolean> {
  return audio.play().then(
    () => true,
    (err) => {
      console.warn("Audio playback failed to start", err);
      return false;
    }
  );
}

// timeupdate comes about every 250 ms, too late to stop on a passage's last
// word, so its end is timed (DIAAT-535).
const TIME_THE_STOP_WITHIN_SECONDS = 0.3;
const STOP_NOW_WITHIN_SECONDS = 0.05;

/** An <audio> source cannot send the tab's jurisdiction as a header (DIAAT-334). */
export function audioSrcOf(dayId: string): string {
  return withTabJurisdiction(apiPath(`/api/audio/${dayId}`));
}

interface UseHearingAudioOptions {
  /** The day the player is on (the page's derived active day). */
  activeDayId: string;
  /** Moves the player's selection to another day (the page's `activeDayId` state). */
  setActiveDayId: (dayId: string) => void;
  /**
   * Called before a seek the judge asked for (a timestamp, a result, a word to check): the page
   * drops the search jump it was still to make, as a place they seek to takes over from it.
   */
  beforeSeek?: () => void;
}

/**
 * The one `<audio>` element of a hearing's transcript and everything around it (DIAAT-428, 246,
 * 334), moved out of `HearingDetailView` so the legacy page and the workspace's Transcript tab run
 * one implementation. One element plays one day at a time: the active day.
 */
export function useHearingAudio({
  activeDayId,
  setActiveDayId,
  beforeSeek,
}: UseHearingAudioOptions) {
  const audioSrc = useMemo(() => audioSrcOf(activeDayId), [activeDayId]);

  const activeDayRef = useRef(activeDayId);
  activeDayRef.current = activeDayId;

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCleanupRef = useRef<(() => void) | null>(null);
  // Where to go once another day's audio has loaded (a seek before then is lost).
  const pendingSeekRef = useRef<number | null>(null);
  // And whether to play from there, as the player was playing when the judge
  // went to a result on that day.
  const playOnLoadRef = useRef(false);
  // Told whether a quote's time button (`seekAndPlay`) really got the audio playing, or could not.
  const playResultRef = useRef<((played: boolean) => void) | null>(null);
  // A passage Ask is playing: where it ends now (its section can be combined with another), or
  // undefined while that is not known. Playing stops there.
  const passageEndRef = useRef<(() => number | undefined) | null>(null);
  const passageStopRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioFailedDayId, setAudioFailedDayId] = useState<string | null>(null);
  const audioAvailable = audioFailedDayId !== activeDayId;
  // The per-word "spoken now" highlight can be tiring to read alongside a long
  // transcript (and can look out of sync), so readers can toggle it off
  // (DIAAT-246). Defaults ON. Starts from the default rather than reading
  // localStorage during render, so SSR and the first client render agree
  // (no hydration mismatch); the stored choice is applied in an effect below.
  const [syncHighlight, setSyncHighlight] = useState(true);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(SYNC_HIGHLIGHT_STORAGE_KEY);
      if (stored !== null) setSyncHighlight(stored === "true");
    } catch {
      // Private-mode / storage-disabled browsers: just keep the default.
    }
  }, []);

  const toggleSyncHighlight = useCallback(() => {
    setSyncHighlight((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SYNC_HIGHLIGHT_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage failures — the in-memory toggle still works.
      }
      return next;
    });
  }, []);

  // Stable (they read a ref), as the element's listeners below keep the first ones.
  const reportPlay = useCallback((played: boolean) => {
    const report = playResultRef.current;
    playResultRef.current = null;
    report?.(played);
  }, []);
  const startAndReport = useCallback(
    (audio: HTMLAudioElement) => {
      void startPlaying(audio).then(reportPlay);
    },
    [reportPlay]
  );

  // A callback ref (rather than an effect) so listeners attach exactly when
  // the <audio> element mounts — which happens on first render if a day is
  // already COMPLETED, or later, whenever polling flips one to COMPLETED.
  // Stabilised with useCallback (empty deps): the page re-renders
  // frequently (timeupdate -> setPosition), and a ref callback recreated
  // every render makes React detach/reattach these listeners on every one.
  // The element stays when the selected day changes: only its src does.
  const attachAudioRef = useCallback(
    (el: HTMLAudioElement | null) => {
      audioCleanupRef.current?.();
      audioCleanupRef.current = null;
      // The element going (the tab left, the day deleted) stops playing: a removed element is
      // paused by the browser as well, this does not wait for that (SD-16).
      if (!el) audioElRef.current?.pause();
      audioElRef.current = el;
      if (!el) return;

      const stopAtPassageEnd = () => {
        clearTimeout(passageStopRef.current);
        const endOf = passageEndRef.current;
        if (!endOf || el.paused || pendingSeekRef.current !== null) return;
        const end = endOf();
        if (end === undefined) return;
        const secondsLeft = (end - el.currentTime) / (el.playbackRate || 1);
        if (secondsLeft > TIME_THE_STOP_WITHIN_SECONDS) return;
        if (secondsLeft > STOP_NOW_WITHIN_SECONDS) {
          passageStopRef.current = setTimeout(
            stopAtPassageEnd,
            secondsLeft * 1000
          );
          return;
        }
        passageEndRef.current = null;
        el.pause();
      };
      const onTimeUpdate = () => {
        setPosition(el.currentTime);
        stopAtPassageEnd();
      };
      const onLoadedMetadata = () => {
        setAudioDuration(el.duration);
        const pending = pendingSeekRef.current;
        if (pending !== null) {
          pendingSeekRef.current = null;
          el.currentTime = pending;
          setPosition(pending);
        }
        if (playOnLoadRef.current) {
          playOnLoadRef.current = false;
          startAndReport(el);
        }
      };
      const onPlay = () => setPlaying(true);
      const onPause = () => setPlaying(false);
      const onError = () => {
        pendingSeekRef.current = null;
        playOnLoadRef.current = false;
        reportPlay(false);
        setAudioFailedDayId(activeDayRef.current);
        // The element only says it failed: if the API refused because the tab's context is stale or
        // the account was deactivated, ask again with fetch so the stale-tab or account notice shows.
        void probeForRefusal(el.currentSrc || el.src);
      };

      el.addEventListener("timeupdate", onTimeUpdate);
      el.addEventListener("loadedmetadata", onLoadedMetadata);
      el.addEventListener("play", onPlay);
      el.addEventListener("pause", onPause);
      el.addEventListener("error", onError);

      audioCleanupRef.current = () => {
        clearTimeout(passageStopRef.current);
        el.removeEventListener("timeupdate", onTimeUpdate);
        el.removeEventListener("loadedmetadata", onLoadedMetadata);
        el.removeEventListener("play", onPlay);
        el.removeEventListener("pause", onPause);
        el.removeEventListener("error", onError);
      };
    },
    [reportPlay, startAndReport]
  );

  const togglePlay = () => {
    const audio = audioElRef.current;
    if (!audio) return;
    // The judge's own play or pause wins over playing on from a result.
    playOnLoadRef.current = false;
    playResultRef.current = null;
    if (audio.paused) {
      void startPlaying(audio);
    } else {
      audio.pause();
    }
  };

  const seekTo = (time: number) => {
    const audio = audioElRef.current;
    if (!audio) return;
    passageEndRef.current = null;
    setPosition(time);
    // The day's audio has not loaded yet: the latest seek waits for it.
    if (pendingSeekRef.current !== null) {
      pendingSeekRef.current = time;
      return;
    }
    audio.currentTime = time;
  };

  // Puts the player (and the sidebar) on another day, at `time` once its
  // audio has loaded. It plays on from there only where the judge can pause
  // it: not on a day whose audio has failed, as that day shows no player.
  const selectDay = (dayId: string, time = 0, play = false) => {
    // Another request for a moment replaces one still waiting.
    playResultRef.current = null;
    const playOn = play && dayId !== audioFailedDayId;
    if (dayId === activeDayId) {
      seekTo(time);
      if (playOn && pendingSeekRef.current !== null) {
        playOnLoadRef.current = true;
      }
      return;
    }
    passageEndRef.current = null;
    audioElRef.current?.pause();
    pendingSeekRef.current = time;
    playOnLoadRef.current = playOn;
    activeDayRef.current = dayId;
    setActiveDayId(dayId);
    setPlaying(false);
    setPosition(time);
    setAudioDuration(0);
  };

  // A day the judge picks, or a place they seek to, takes over from a result
  // the search was still to go to.
  const seekDay = (dayId: string, time: number) => {
    beforeSeek?.();
    selectDay(dayId, time);
  };

  // A quote's time button (DIAAT-545): go to the moment and play from it. On the day already in the
  // player a loaded element plays at once; another day (or one still loading) plays once its audio
  // has loaded. A day whose audio has failed is gone to but not played, as it shows no player.
  // `onResult` hears whether the audio really started: it can be refused (the browser's autoplay
  // rules, after a change of page) or the day's audio can fail to load.
  const seekAndPlay = (
    dayId: string,
    time: number,
    onResult?: (played: boolean) => void
  ) => {
    beforeSeek?.();
    selectDay(dayId, time, true);
    const audio = audioElRef.current;
    if (dayId === audioFailedDayId || (dayId === activeDayId && !audio)) {
      onResult?.(false);
      return;
    }
    playResultRef.current = onResult ?? null;
    if (dayId === activeDayId && audio && pendingSeekRef.current === null) {
      // The judge's own play or pause wins over an earlier "play on once loaded".
      playOnLoadRef.current = false;
      startAndReport(audio);
    }
  };

  // A passage Ask found (DIAAT-535): go to it and, asked to play, play it and stop at its end.
  // Says whether it plays: not on a day whose audio has failed.
  const goToPassage = (
    dayId: string,
    time: number,
    play: boolean,
    endOf: () => number | undefined
  ): boolean => {
    const audio = audioElRef.current;
    const playNow =
      play &&
      dayId === activeDayId &&
      audioAvailable &&
      pendingSeekRef.current === null;
    // No player until the day's transcript loads: it starts from here then.
    if (!audio) pendingSeekRef.current = time;
    selectDay(dayId, time, play);
    const plays = play && dayId !== audioFailedDayId;
    passageEndRef.current = plays ? endOf : null;
    if (playNow && audio) {
      playOnLoadRef.current = false;
      void startPlaying(audio);
    }
    return plays;
  };

  // Stable reference (reads the ref, not React state) so the active
  // segment's rAF-driven word-highlight loop can poll real playback
  // position at animation-frame precision instead of waiting on the
  // <audio> element's much coarser timeupdate event.
  const getCurrentTime = useCallback(
    () => audioElRef.current?.currentTime ?? 0,
    []
  );

  const setSpeed = (speed: number) => {
    if (audioElRef.current) audioElRef.current.playbackRate = speed;
  };

  /** Whether the player is playing, or is to play on from a result once its day's audio loads. */
  const playingOrAboutTo = () =>
    audioElRef.current?.paused === false || playOnLoadRef.current;

  return {
    audioSrc,
    attachAudioRef,
    audioElRef,
    audioAvailable,
    playing,
    position,
    audioDuration,
    syncHighlight,
    toggleSyncHighlight,
    togglePlay,
    seekTo,
    selectDay,
    seekDay,
    seekAndPlay,
    goToPassage,
    getCurrentTime,
    setSpeed,
    playingOrAboutTo,
  };
}

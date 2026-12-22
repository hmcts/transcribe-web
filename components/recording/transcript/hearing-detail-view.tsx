"use client";

import { ChevronDown, ChevronLeft, History } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AskPanel, type ShownPassage } from "@/components/ask/ask-panel";
import { JobProgress } from "@/components/recording/job-status/job-progress";
import { JobStatusBadge } from "@/components/recording/job-status/job-status-badge";
import { AddAudioPanel } from "@/components/recording/transcript/add-audio-panel";
import { AnnouncementRow } from "@/components/recording/transcript/announcement-row";
import { AudioPlayerBar } from "@/components/recording/transcript/audio-player-bar";
import { ChangeCaseReference } from "@/components/recording/transcript/change-case-reference";
import {
  ChangeHearingDate,
  DaySelector,
  DayTranscriptNotLoaded,
  DayWithoutTranscript,
  dayTranscriptId,
  HearingDayHeader,
} from "@/components/recording/transcript/hearing-day-controls";
import { ModificationHistoryTable } from "@/components/recording/transcript/modification-history-table";
import { NeedsReviewPanel } from "@/components/recording/transcript/needs-review-panel";
import { RecordingHistory } from "@/components/recording/transcript/recording-history";
import { TranscriptAccuracy } from "@/components/recording/transcript/transcript-accuracy";
import {
  QUERY_TOO_SHORT,
  type SearchProblem,
  TranscriptSearch,
} from "@/components/recording/transcript/transcript-search";
import {
  LOW_CONFIDENCE_THRESHOLD,
  TranscriptSegment,
} from "@/components/recording/transcript/transcript-segment";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useTranscriptSearch } from "@/hooks/use-transcript-search";
import { probeForRefusal } from "@/lib/access/refusals";
import type { AskSource } from "@/lib/ask/answer";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import {
  type HeardLine,
  isAnnouncement,
  rowIdOf,
  runEnd,
  runStart,
  transcriptRows,
} from "@/lib/recording/announcements";
import { apiPath } from "@/lib/recording/base-path";
import {
  recordingFetch,
  withTabJurisdiction,
} from "@/lib/recording/browser-fetch";
import { hasUnsureWords, shownPieces } from "@/lib/recording/display-runs";
import { formatHearingDate } from "@/lib/recording/hearing-date";
import {
  ALL_DAYS,
  type DaySelection,
  hasTranscript,
  isInFlight,
  shownDayIds,
  withJob,
  withLoadedTranscripts,
  withNewDay,
  withoutDay,
  withoutTranscript,
  withSummaryDates,
} from "@/lib/recording/hearing-days";
import { formatTime } from "@/lib/recording/mock-data";
import {
  countUnit,
  dayName,
  dayReference,
  startTime,
} from "@/lib/recording/recording-label";
import { RECORDING_HOME } from "@/lib/recording/routes";
import {
  type SearchHit,
  searchPattern,
} from "@/lib/recording/transcript-search";
import type {
  Hearing,
  HearingDay,
  HearingSummary,
  TranscriptSegment as Segment,
  TranscriptionJob,
} from "@/lib/recording/types";
import { rawUploadHeaders } from "@/lib/recording/upload-contract";
import { cn } from "@/lib/recording/utils";
import { useFeedbackAbout } from "@/providers/feedback";
import {
  useMultiDayHearings,
  useHearingAssistant,
  useTranscriptAnnouncements,
} from "@/providers/runtime-flags";

const POLL_INTERVAL_MS = 5000;

const SECTION_GONE =
  "This section has changed since the transcript was loaded: it may have been combined with another, for example in another tab. Reload the page to see the latest transcript.";
const OUT_OF_DATE =
  "This page is out of date, so that change cannot be made. Reload the page to see the latest transcript.";
const ACTION_FAILED = "That change could not be saved. Try again.";
const PART_MARKED =
  "Only some of the announcements were marked as speech: the rest could not be saved. Try again.";

// timeupdate comes about every 250 ms, too late to stop on a passage's last
// word, so its end is timed.
const TIME_THE_STOP_WITHIN_SECONDS = 0.3;
const STOP_NOW_WITHIN_SECONDS = 0.05;

interface AskPassage {
  dayId: string;
  segmentId: string;
  time: number;
}

// Persists the reader's audio/transcript sync-highlight preference (DIAAT-246)
// across visits and page reloads.
const SYNC_HIGHLIGHT_STORAGE_KEY = "batch:syncHighlight";

interface HearingDetailViewProps {
  initialHearing: Hearing;
}

// play() returns a promise that can reject (e.g. a pause() interrupts it, or
// the browser blocks autoplay, as it may when playing on from a result once
// its audio loads: the player then shows paused) — the "error" listener
// already handles genuine load failures, so this just avoids an unhandled
// rejection showing up in the console.
function startPlaying(audio: HTMLAudioElement) {
  audio.play().catch((err) => {
    console.warn("Audio playback failed to start", err);
  });
}

// Backend threshold is a 0-100 percent; the per-word highlight compares
// against a 0-1 ratio. Keep them in sync so highlights match the backend
// "needs review" list even under an env override.
function highlightThresholdOf(day: HearingDay) {
  return day.accuracy ? day.accuracy.confidenceThreshold / 100 : undefined;
}

// Combined into another section since, a passage is in the one that holds its time.
function segmentOf(segments: Segment[], passage: AskPassage) {
  return (
    segments.find((s) => s.id === passage.segmentId) ??
    segments.find(
      (s) =>
        passage.time >= s.startTime && passage.time < s.startTime + s.duration
    )
  );
}

/**
 * A hearing's page (DIAAT-428): every day of it, in order, each transcribed
 * on its own. A one-day hearing looks as a recording did before hearings: no
 * day headings. One <audio> element plays one day at a time, the selected day
 * (activeDayId), and the accuracy sidebar is that day's.
 *
 * The hearing comes without transcripts (DIAAT-457): a day's transcript is
 * loaded when the day is selected, as a hearing of several long days can be
 * too big for one response.
 */
export function HearingDetailView({ initialHearing }: HearingDetailViewProps) {
  const multiDayHearings = useMultiDayHearings();
  const transcriptAnnouncements = useTranscriptAnnouncements();
  const hearingAssistant = useHearingAssistant();
  const [hearing, setHearing] = useState(initialHearing);
  const hearingRef = useRef(hearing);
  hearingRef.current = hearing;
  const applyHearing = useCallback((next: Hearing) => {
    hearingRef.current = next;
    setHearing(next);
  }, []);
  // Days read in full (each read of a job has its transcript): one of them
  // without segments has an empty transcript, not one still to load.
  const [loadedDayIds, setLoadedDayIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [failedDayIds, setFailedDayIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const applyJob = useCallback(
    (job: TranscriptionJob) => {
      if (job.status === "COMPLETED") {
        setLoadedDayIds((ids) =>
          ids.has(job.id) ? ids : new Set(ids).add(job.id)
        );
      }
      applyHearing(withJob(hearingRef.current, job));
    },
    [applyHearing]
  );
  const awaitingTranscript = (day: HearingDay) =>
    day.status === "COMPLETED" &&
    day.segments === undefined &&
    !loadedDayIds.has(day.id);
  const mayHaveTranscript = (day: HearingDay) =>
    hasTranscript(day) || awaitingTranscript(day);

  const hearingId = hearing.id;
  const days = hearing.days;
  const severalDays = days.length > 1;
  // The sidebar clears the sticky player and search strip by a CSS variable
  // set on the sidebar alone: as state, each change would draw every section
  // again, and set on the page it would restyle every section. A result or a
  // row scrolled to clears them by the page's scroll padding. Taller than half
  // the window (a short one, or zoomed in), they would hide the transcript, so
  // they scroll with the page instead. An open list of results is left out, or
  // opening it would send the strip away.
  const stickyHeight = useRef<string | null>(null);
  const sidebar = useRef<HTMLElement | null>(null);
  const stopFittingSticky = useRef<(() => void) | null>(null);
  const stickyRef = useCallback((element: HTMLDivElement | null) => {
    stopFittingSticky.current?.();
    stopFittingSticky.current = null;
    if (!element || typeof ResizeObserver === "undefined") return;
    const page = document.documentElement;
    const fit = () => {
      const results = element.querySelector<HTMLElement>(
        "[data-search-results]"
      );
      const sticks =
        element.offsetHeight - (results?.offsetHeight ?? 0) <=
        window.innerHeight / 2;
      element.style.position = sticks ? "" : "static";
      stickyHeight.current = `${sticks ? element.offsetHeight : 0}px`;
      page.style.scrollPaddingTop = `calc(${stickyHeight.current} + var(--pinned-top))`;
      sidebar.current?.style.setProperty(
        "--sticky-height",
        stickyHeight.current
      );
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    window.addEventListener("resize", fit);
    stopFittingSticky.current = () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      page.style.scrollPaddingTop = "";
    };
  }, []);
  const sidebarRef = useCallback((element: HTMLElement | null) => {
    sidebar.current = element;
    if (element && stickyHeight.current) {
      element.style.setProperty("--sticky-height", stickyHeight.current);
    }
  }, []);

  const [activeDayId, setActiveDayId] = useState(
    () =>
      (
        initialHearing.days.find(hasTranscript) ??
        initialHearing.days.find((day) => day.status === "COMPLETED") ??
        initialHearing.days[0]
      ).id
  );
  // The selected day while it has (or may have) a transcript to play; else
  // (deleted, not transcribed yet, or empty) the first day with one already
  // loaded: another day's transcript is only loaded when it is selected.
  const selectedDay = days.find((day) => day.id === activeDayId);
  const activeDay: HearingDay =
    (selectedDay && mayHaveTranscript(selectedDay) ? selectedDay : undefined) ??
    days.find(hasTranscript) ??
    selectedDay ??
    days[0];
  const activeDayRef = useRef(activeDay.id);
  activeDayRef.current = activeDay.id;
  const activeDayPlayable = hasTranscript(activeDay);
  // A fallback that has become the day played is the selection from then on,
  // so a selected day finishing later does not take the player back to it.
  useEffect(() => {
    if (activeDayPlayable && activeDay.id !== activeDayId) {
      setActiveDayId(activeDay.id);
    }
  }, [activeDayPlayable, activeDay.id, activeDayId]);
  // DIAAT-461: the feedback form names the hearing as this page does; only ids
  // are sent. Every day's transcript is on the page, so no day is named unless
  // there is only one.
  useFeedbackAbout({
    hearingId: hearing.id,
    dayId: severalDays ? null : activeDay.id,
    label: [
      hearing.caseReference,
      severalDays
        ? `${days.length} days`
        : formatHearingDate(activeDay.hearingDate),
    ]
      .filter(Boolean)
      .join(", "),
  });

  const loadingDayIds = useRef(new Set<string>());
  const [loadingShown, setLoadingShown] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const search = useTranscriptSearch(
    days,
    loadingShown,
    loadedDayIds,
    activeDay.id
  );
  const takeSearchedJob = search.takeJob;
  const loadTranscript = useCallback(
    async (dayId: string) => {
      if (loadingDayIds.current.has(dayId)) return;
      const searched = takeSearchedJob(dayId);
      if (searched) {
        applyJob(searched);
        return;
      }
      loadingDayIds.current.add(dayId);
      setLoadingShown(new Set(loadingDayIds.current));
      try {
        const response = await recordingFetch(apiPath(`/api/jobs/${dayId}`), {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`Transcript load failed: ${response.status}`);
        }
        const body = await response.json();
        if (!body?.job) throw new Error("Transcript load failed: no job");
        applyJob(body.job as TranscriptionJob);
      } catch (err) {
        console.error("Failed to load the transcript", err);
        setFailedDayIds((ids) => new Set(ids).add(dayId));
      } finally {
        loadingDayIds.current.delete(dayId);
        setLoadingShown(new Set(loadingDayIds.current));
      }
    },
    [applyJob, takeSearchedJob]
  );
  // A day the search is downloading is taken from it once it lands: downloaded
  // by both, it would be audited as viewed twice.
  const searchLoadsActiveDay = search.searchingDayId === activeDay.id;
  const dayToLoad =
    awaitingTranscript(activeDay) &&
    !failedDayIds.has(activeDay.id) &&
    !searchLoadsActiveDay
      ? activeDay.id
      : null;
  useEffect(() => {
    if (dayToLoad) void loadTranscript(dayToLoad);
  }, [dayToLoad, loadTranscript]);

  // An <audio> source cannot send the tab's jurisdiction as a header (DIAAT-334).
  const audioSrc = useMemo(
    () => withTabJurisdiction(apiPath(`/api/audio/${activeDay.id}`)),
    [activeDay.id]
  );

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCleanupRef = useRef<(() => void) | null>(null);
  // Where to go once another day's audio has loaded (a seek before then is lost).
  const pendingSeekRef = useRef<number | null>(null);
  // And whether to play from there, as the player was playing when the judge
  // went to a result on that day.
  const playOnLoadRef = useRef(false);
  const askPassageRef = useRef<AskPassage | null>(null);
  const askStopTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioFailedDayId, setAudioFailedDayId] = useState<string | null>(null);
  const audioAvailable = audioFailedDayId !== activeDay.id;
  const [showModificationHistory, setShowModificationHistory] = useState(false);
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

  // A callback ref (rather than an effect) so listeners attach exactly when
  // the <audio> element mounts — which happens on first render if a day is
  // already COMPLETED, or later, whenever polling flips one to COMPLETED.
  // Stabilised with useCallback (empty deps): this component re-renders
  // frequently (timeupdate -> setPosition), and a ref callback recreated
  // every render makes React detach/reattach these listeners on every one.
  // The element stays when the selected day changes: only its src does.
  const attachAudioRef = useCallback((el: HTMLAudioElement | null) => {
    audioCleanupRef.current?.();
    audioCleanupRef.current = null;
    audioElRef.current = el;
    if (!el) return;

    const stopAtAskPassageEnd = () => {
      clearTimeout(askStopTimerRef.current);
      const passage = askPassageRef.current;
      if (!passage || el.paused || pendingSeekRef.current !== null) return;
      const day = hearingRef.current.days.find((d) => d.id === passage.dayId);
      const segment =
        day && hasTranscript(day)
          ? segmentOf(day.segments, passage)
          : undefined;
      if (!segment || !(segment.duration > 0)) return;
      const secondsLeft =
        (segment.startTime + segment.duration - el.currentTime) /
        (el.playbackRate || 1);
      if (secondsLeft > TIME_THE_STOP_WITHIN_SECONDS) return;
      if (secondsLeft > STOP_NOW_WITHIN_SECONDS) {
        askStopTimerRef.current = setTimeout(
          stopAtAskPassageEnd,
          secondsLeft * 1000
        );
        return;
      }
      askPassageRef.current = null;
      el.pause();
    };
    const onTimeUpdate = () => {
      setPosition(el.currentTime);
      stopAtAskPassageEnd();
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
        startPlaying(el);
      }
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onError = () => {
      pendingSeekRef.current = null;
      playOnLoadRef.current = false;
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
      clearTimeout(askStopTimerRef.current);
      el.removeEventListener("timeupdate", onTimeUpdate);
      el.removeEventListener("loadedmetadata", onLoadedMetadata);
      el.removeEventListener("play", onPlay);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("error", onError);
    };
  }, []);

  const togglePlay = () => {
    const audio = audioElRef.current;
    if (!audio) return;
    // The judge's own play or pause wins over playing on from a result.
    playOnLoadRef.current = false;
    if (audio.paused) {
      startPlaying(audio);
    } else {
      audio.pause();
    }
  };

  const seekTo = (time: number) => {
    const audio = audioElRef.current;
    if (!audio) return;
    askPassageRef.current = null;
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
    const playOn = play && dayId !== audioFailedDayId;
    if (dayId === activeDay.id) {
      seekTo(time);
      if (playOn && pendingSeekRef.current !== null) {
        playOnLoadRef.current = true;
      }
      return;
    }
    askPassageRef.current = null;
    audioElRef.current?.pause();
    pendingSeekRef.current = time;
    playOnLoadRef.current = playOn;
    activeDayRef.current = dayId;
    setActiveDayId(dayId);
    setPlaying(false);
    setPosition(time);
    setAudioDuration(0);
  };

  // Stable reference (reads the ref, not React state) so the active
  // segment's rAF-driven word-highlight loop can poll real playback
  // position at animation-frame precision instead of waiting on the
  // <audio> element's much coarser timeupdate event.
  const getCurrentTime = useCallback(
    () => audioElRef.current?.currentTime ?? 0,
    []
  );

  // Which days are expanded (DIAAT-429). Only a hearing of several days can
  // collapse any: it alone has the selector.
  const [daySelection, setDaySelection] = useState<DaySelection>(ALL_DAYS);
  const shownDays = severalDays
    ? shownDayIds(days, daySelection)
    : new Set(days.map((day) => day.id));

  // Selecting a day loads its transcript, again after a failure.
  const retryTranscript = (dayId: string) =>
    setFailedDayIds((ids) => {
      if (!ids.has(dayId)) return ids;
      const next = new Set(ids);
      next.delete(dayId);
      return next;
    });

  const searchDayIds = useRef(new Set<string>());
  const pendingHitRef = useRef<{ hit: SearchHit; play: boolean } | null>(null);
  const jumpToFirstResult = useRef(false);
  const askJumpPending = useRef(false);
  const judgeMoveCount = useRef(0);
  // A day the judge picks, or a place they seek to, takes over from a result
  // the search, or a passage Ask, was still to go to.
  const dropSearchJumps = () => {
    pendingHitRef.current = null;
    jumpToFirstResult.current = false;
    askJumpPending.current = false;
    judgeMoveCount.current += 1;
  };
  const seekDay = (dayId: string, time: number) => {
    dropSearchJumps();
    selectDay(dayId, time);
  };

  const chooseDays = (selection: DaySelection) => {
    setDaySelection(selection);
    const day = days.find((d) => d.id === selection);
    if (day) dropSearchJumps();
    if (day && mayHaveTranscript(day)) {
      searchDayIds.current.delete(day.id);
      retryTranscript(day.id);
      selectDay(day.id);
    }
  };

  // A day put in the player while collapsed becomes the one day shown.
  const showDay = (dayId: string) => {
    if (shownDays.has(dayId)) return;
    // Rendered now, so the segment can be scrolled to straight after.
    flushSync(() => setDaySelection(dayId));
  };

  const openDay = (dayId: string) => {
    dropSearchJumps();
    searchDayIds.current.delete(dayId);
    retryTranscript(dayId);
    showDay(dayId);
    selectDay(dayId);
  };

  // "Needs review" items live in a separate sidebar list — jumping to one
  // should also bring its actual transcript segment into view, not just
  // move the audio position.
  const seekAndScrollToSegment = (day: HearingDay, time: number) => {
    showDay(day.id);
    seekDay(day.id, time);
    const segment = day.segments?.find(
      (s) => time >= s.startTime && time < s.startTime + s.duration
    );
    if (segment) {
      // Within the day's own list: segment ids are only unique within a job.
      // An announcement is in its run's row (DIAAT-458).
      const rowId = rowIdOf(day.segments ?? [], segment);
      const list = document.querySelector(`[data-day-id="${day.id}"]`);
      const element = Array.from(list?.querySelectorAll("[id]") ?? []).find(
        (el) => el.id === rowId
      );
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const [searchAnnouncement, setSearchAnnouncement] = useState({
    text: "",
    again: false,
  });
  // Words read out last time are read out again: a space no one hears is added
  // or taken away, so that the region changes.
  const announceSearch = (text: string) =>
    setSearchAnnouncement((last) => ({ text, again: !last.again }));
  const [searchRuns, setSearchRuns] = useState(0);
  const [markToShow, setMarkToShow] = useState(0);

  const describeHit = (hit: SearchHit) => {
    const day = days.find((d) => d.id === hit.dayId);
    return [
      severalDays && day ? dayName(day) : undefined,
      formatTime(hit.time),
      hit.speaker,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  // A day the judge is in stays drawn: an editor open there holds a draft, and
  // focus there would drop to the start of the page.
  const judgeIsIn = (dayId: string) => {
    const list = document.querySelector(`[data-day-id="${dayId}"]`);
    return Boolean(
      list?.querySelector("input, textarea") ||
        list?.contains(document.activeElement)
    );
  };

  // Each day drawn costs about 200 MB, so the search keeps only its latest
  // result's day drawn. One still loading, or any while a change is saved,
  // waits for the next result: the answer would draw it again.
  const letSearchDaysGo = (dayId: string) => {
    if (saving) return;
    for (const searchDayId of [...searchDayIds.current]) {
      if (searchDayId === dayId || judgeIsIn(searchDayId)) continue;
      if (loadingDayIds.current.has(searchDayId)) continue;
      const day = hearingRef.current.days.find((d) => d.id === searchDayId);
      if (day && hasTranscript(day)) {
        search.keepJob(day);
        applyHearing(withoutTranscript(hearingRef.current, day.id));
        setLoadedDayIds((ids) => {
          const next = new Set(ids);
          next.delete(day.id);
          return next;
        });
      }
      searchDayIds.current.delete(searchDayId);
    }
  };

  const goToResult = (place: number, alsoSay: readonly string[] = []) => {
    // Plays on from this result if the player was playing, or was to play
    // from the result gone to before it.
    const play =
      audioElRef.current?.paused === false ||
      playOnLoadRef.current ||
      pendingHitRef.current?.play === true;
    dropSearchJumps();
    const hit = search.choose(place);
    const result = `Result ${place + 1} of ${search.total}${search.complete ? "" : " so far"}, ${describeHit(hit).replaceAll(" · ", ", ")}`;
    announceSearch(
      alsoSay.length > 0 ? `${result}. ${alsoSay.join(" ")}` : result
    );
    const day = hearingRef.current.days.find((d) => d.id === hit.dayId);
    if (!day) return;
    if (!hasTranscript(day)) {
      // A day without its transcript yet, in the player or still loading, is
      // one the judge chose: it stays theirs.
      if (day.id !== activeDay.id && !loadingDayIds.current.has(day.id)) {
        searchDayIds.current.add(day.id);
      }
      const searched = search.takeJob(day.id);
      if (!searched) {
        pendingHitRef.current = { hit, play };
        retryTranscript(day.id);
        selectDay(day.id);
        letSearchDaysGo(day.id);
        showDay(day.id);
        return;
      }
      applyJob(searched);
    }
    // In the player before the others go, or one let go could be loaded again
    // as the day played; drawn together, so none is drawn again on its way out.
    selectDay(day.id, hit.seekTime, play);
    letSearchDaysGo(day.id);
    showDay(day.id);
    setMarkToShow((count) => count + 1);
  };

  const [askMark, setAskMark] = useState<AskPassage | null>(null);
  const showAskPassage = (source: AskSource, play: boolean): ShownPassage => {
    const day = hearingRef.current.days.find((d) => d.id === source.dayId);
    if (!day) return null;
    dropSearchJumps();
    searchDayIds.current.delete(day.id);
    retryTranscript(day.id);
    showDay(day.id);
    const audio = audioElRef.current;
    const playNow =
      play &&
      day.id === activeDay.id &&
      audioAvailable &&
      pendingSeekRef.current === null;
    // No player until the day's transcript loads: it starts from here then.
    if (!audio) pendingSeekRef.current = source.startTime;
    selectDay(day.id, source.startTime, play);
    const passage = {
      dayId: day.id,
      segmentId: source.segmentId,
      time: source.startTime,
    };
    const plays = play && day.id !== audioFailedDayId;
    askPassageRef.current = plays ? passage : null;
    if (playNow && audio) {
      playOnLoadRef.current = false;
      startPlaying(audio);
    }
    askJumpPending.current = true;
    setAskMark(passage);
    return plays ? "playing" : "showing";
  };
  const askReplyTo = (source: AskSource): AskSource | "loading" | null => {
    const day = hearingRef.current.days.find((d) => d.id === source.dayId);
    if (!day) return null;
    if (!hasTranscript(day)) {
      return loadingDayIds.current.has(day.id) ||
        search.searchingDayId === day.id
        ? "loading"
        : null;
    }
    const said = day.segments.filter((s) => !isAnnouncement(s));
    let at = said.findIndex((s) => s.id === source.segmentId);
    if (at < 0) {
      at = said.findIndex(
        (s) =>
          source.startTime >= s.startTime &&
          source.startTime < s.startTime + s.duration
      );
    }
    const reply =
      at < 0
        ? undefined
        : said.slice(at + 1).find((s) => s.speaker !== said[at].speaker);
    if (!reply) return null;
    return {
      n: 1,
      dayId: day.id,
      day: source.day,
      segmentId: reply.id,
      startTime: reply.startTime,
      speaker: reply.speaker,
      text: shownPieces(reply)
        .map((piece) => piece.text)
        .join(" "),
      checkWords:
        hasUnsureWords(
          reply,
          highlightThresholdOf(day) ?? LOW_CONFIDENCE_THRESHOLD
        ) ||
        (day.lowConfidenceSegments ?? []).some(
          (item) =>
            item.startTime === reply.startTime && item.speaker === reply.speaker
        ),
    };
  };
  const forgetAskPassage = () => {
    askJumpPending.current = false;
    setAskMark(null);
  };
  const askMarkRowId = (() => {
    if (!askMark) return null;
    const day = days.find((d) => d.id === askMark.dayId);
    if (!day || !hasTranscript(day)) return null;
    const segment = segmentOf(day.segments, askMark);
    return segment ? rowIdOf(day.segments, segment) : null;
  })();
  useEffect(() => {
    if (!askMark || !askMarkRowId || !askJumpPending.current) return;
    const list = document.querySelector(`[data-day-id="${askMark.dayId}"]`);
    const row = Array.from(list?.querySelectorAll("[id]") ?? []).find(
      (el) => el.id === askMarkRowId
    );
    if (!row) return;
    askJumpPending.current = false;
    row.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  const stepResult = (by: 1 | -1) => {
    if (search.total === 0) return;
    goToResult(search.stepTo(by));
  };

  const searchProblems: SearchProblem[] = [
    ...search.failedDayIds.map((dayId) => {
      const day = days.find((d) => d.id === dayId);
      return {
        key: `failed-${dayId}`,
        text: `${severalDays && day ? dayName(day) : "The transcript"} could not be searched.`,
        onRetry: () => {
          if (search.total === 0) jumpToFirstResult.current = true;
          search.retry(dayId);
        },
      };
    }),
    ...search.inFlightDayIds.map((dayId) => {
      const day = days.find((d) => d.id === dayId);
      return {
        key: `in-flight-${dayId}`,
        text: `${day ? dayName(day) : "A day"} is still being transcribed and was not searched.`,
      };
    }),
  ];

  const startSearch = (query: string) => {
    pendingHitRef.current = null;
    jumpToFirstResult.current = true;
    setSearchRuns((runs) => runs + 1);
    announceSearch(searchPattern(query) ? "" : QUERY_TOO_SHORT);
    search.search(query);
  };

  const clearSearch = () => {
    dropSearchJumps();
    announceSearch("");
    search.clear();
  };

  useEffect(() => {
    if (markToShow === 0) return;
    document
      .querySelector("mark[data-search-current]")
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [markToShow]);

  // A jump can show another day, which is not done while rendering. More
  // results arriving first only put the jump off. Each search starts a jump of
  // its own, even one finding as many results as the last. Once a search is
  // over with none found, a result a day or a correction brings later is not
  // jumped to: the judge did not ask for it then.
  // biome-ignore lint/correctness/useExhaustiveDependencies: goes to the first result once per search
  useEffect(() => {
    if (!jumpToFirstResult.current) return;
    if (search.total === 0) {
      if (search.complete || !search.valid) jumpToFirstResult.current = false;
      return;
    }
    const timer = setTimeout(() => {
      if (!jumpToFirstResult.current) return;
      goToResult(
        0,
        search.complete ? searchProblems.map((problem) => problem.text) : []
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [search.total, search.complete, searchRuns]);

  useEffect(() => {
    const pending = pendingHitRef.current;
    if (!pending) return;
    const { hit, play } = pending;
    const day = days.find((d) => d.id === hit.dayId);
    if (!day || failedDayIds.has(hit.dayId)) {
      pendingHitRef.current = null;
    } else if (hasTranscript(day)) {
      pendingHitRef.current = null;
      selectDay(day.id, hit.seekTime, play);
      setMarkToShow((count) => count + 1);
    }
  });

  // When a search is over, the count is final: it is read out then, with what
  // could not be searched, for each search and each Try again. A search that
  // ends as it goes to its first result says what could not be searched with
  // that result instead, as the result would be read out over it.
  const searchDone = search.complete;
  // biome-ignore lint/correctness/useExhaustiveDependencies: announces the count only when the search finishes
  useEffect(() => {
    const query = search.query;
    if (query === null || !searchDone) return;
    const total = search.total;
    if (total > 0 && jumpToFirstResult.current) return;
    announceSearch(
      [
        total === 0
          ? `No results found for “${query}”.`
          : `${total} result${total === 1 ? "" : "s"} for “${query}”.`,
        ...searchProblems.map((problem) => problem.text),
      ].join(" ")
    );
  }, [searchRuns, searchDone]);

  const [combining, setCombining] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const requestQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [inFlight, setInFlight] = useState(0);
  // Counted whether a change was made or refused: the API records both, and
  // an open History reads its rows again for each.
  const [changesAnswered, setChangesAnswered] = useState(0);
  const answered = () => setChangesAnswered((count) => count + 1);

  // One request at a time, so a slower response can't put back an older copy
  // of the transcript. Each holds off a switch, which reloads the tab, until it
  // is done, even once the page has gone (DIAAT-458).
  const enqueue = <T,>(request: () => Promise<T>): Promise<T> => {
    setInFlight((count) => count + 1);
    const run = holdJurisdictionSwitch(
      requestQueue.current.then(request)
    ).finally(() => {
      setInFlight((count) => count - 1);
      answered();
    });
    requestQueue.current = run.catch(() => undefined);
    return run;
  };

  // Each day is a job of its own: a segment is changed through its day's job.
  // A 404 is a day, or an entry in its history, out of reach since the page
  // loaded: deleted, say, or in a jurisdiction where recordings are now off.
  const segmentAction = (
    dayId: string,
    segmentId: string,
    path: string,
    init: RequestInit,
    outOfDate: readonly number[] = []
  ) =>
    enqueue(async () => {
      setActionError(null);
      try {
        const response = await recordingFetch(
          apiPath(
            `/api/jobs/${dayId}/segments/${encodeURIComponent(segmentId)}${path}`
          ),
          init
        );
        if (response.status === 409) setActionError(SECTION_GONE);
        else if (response.status === 404 || outOfDate.includes(response.status))
          setActionError(OUT_OF_DATE);
        if (!response.ok) {
          throw new Error(`Segment request failed: ${response.status}`);
        }
        const body = await response.json();
        applyJob(body.job as TranscriptionJob);
      } catch (err) {
        setActionError((current) => current ?? ACTION_FAILED);
        throw err;
      }
    });

  const patchJson = (body: unknown): RequestInit => ({
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  // A 422 means the section, or the one after it, is no longer what this page
  // shows: there is none, or it is an announcement now.
  const combine = (dayId: string, segmentId: string, nextSegmentId: string) => {
    setCombining(true);
    return segmentAction(
      dayId,
      segmentId,
      "/merge-next",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nextSegmentId }),
      },
      [422]
    )
      .catch(() => undefined)
      .finally(() => setCombining(false));
  };

  // Refused as 403 once announcements are switched off, and as 422 when the
  // section is no longer what this page shows.
  const sendKind = (dayId: string, segmentId: string, body: unknown) =>
    segmentAction(dayId, segmentId, "/kind", patchJson(body), [403, 422]);

  // DIAAT-458: marking a section as speech or as an announcement replaces the
  // control that was used, so the keyboard is moved to what took its place and
  // a screen reader is told what happened.
  const [actionStatus, setActionStatus] = useState("");
  const afterRender = useRef<(() => void) | null>(null);
  useEffect(() => {
    const run = afterRender.current;
    afterRender.current = null;
    run?.();
  });

  const focusIn = (
    dayId: string,
    segmentId: string | undefined,
    control: string
  ) => {
    // Not when the person has moved to another control while it was saving.
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const list = document.querySelector(`[data-day-id="${dayId}"]`);
    const row = Array.from(list?.querySelectorAll("[id]") ?? []).find(
      (el) => el.id === segmentId
    );
    row?.querySelector<HTMLElement>(control)?.focus();
  };

  const segmentsOf = (dayId: string): Segment[] =>
    hearingRef.current.days.find((day) => day.id === dayId)?.segments ?? [];

  // One mark at a time over the whole page: marking a run replaces the row it
  // was started from, and the row that takes its place has to wait as well.
  // A switch waits for the whole mark, as a run is several requests.
  const [marking, setMarking] = useState(false);
  const whileMarking = async (mark: () => Promise<void>) => {
    setMarking(true);
    // Cleared first, so that the same words as last time are read out again.
    setActionStatus("");
    try {
      await holdJurisdictionSwitch(mark());
    } finally {
      setMarking(false);
    }
  };

  // Marking and combining replace sections, so they hold the page: while one is
  // saved nothing else is saved, and neither starts while anything is saved.
  const holding = marking || combining;
  const saving = inFlight > 0 || holding;

  const markSpeech = (dayId: string, line: HeardLine) =>
    whileMarking(async () => {
      const before = new Set(segmentsOf(dayId).map((s) => s.id));
      await sendKind(dayId, line.segmentId, {
        kind: "speech",
        phraseIndex: line.phraseIndex,
      });
      afterRender.current = () => {
        // The section it became keeps the id when it is all, or the start, of
        // what was marked; otherwise it is the one that was not there before.
        const sections = segmentsOf(dayId).filter((s) => !isAnnouncement(s));
        const section =
          sections.find((s) => s.id === line.segmentId) ??
          sections.find((s) => !before.has(s.id));
        focusIn(dayId, section?.id, "button, [role='button']");
      };
      setActionStatus(
        `Marked as speech: the announcement at ${formatTime(line.startTime)}.`
      );
    });

  // Each section of the run in turn: a run can span sections, and each is
  // marked through its own request.
  const markAllSpeech = (dayId: string, run: Segment[]) =>
    whileMarking(async () => {
      let marked = 0;
      try {
        for (const segment of run) {
          await sendKind(dayId, segment.id, { kind: "speech" });
          marked += 1;
        }
      } catch (err) {
        if (marked > 0) {
          // The sections before this one are speech now, and the row the
          // button was in went with them: say so, at what is left of the run.
          setActionError((current) =>
            current === SECTION_GONE || current === OUT_OF_DATE
              ? `Only some of the announcements were marked as speech. ${current}`
              : PART_MARKED
          );
          afterRender.current = () =>
            focusIn(dayId, run[marked].id, "button[aria-expanded]");
        }
        throw err;
      }
      afterRender.current = () =>
        focusIn(dayId, run[0].id, "button, [role='button']");
      setActionStatus(
        `Marked as speech: the announcements from ${formatTime(runStart(run))}.`
      );
    });

  const markAnnouncement = (dayId: string, segment: Segment) =>
    whileMarking(async () => {
      await sendKind(dayId, segment.id, { kind: "announcement" });
      afterRender.current = () => {
        const row = transcriptRows(segmentsOf(dayId)).find(
          (r) =>
            "announcements" in r &&
            r.announcements.some((s) => s.id === segment.id)
        );
        focusIn(
          dayId,
          row && "announcements" in row ? row.announcements[0].id : undefined,
          "button[aria-expanded]"
        );
      };
      setActionStatus(
        `Marked as an announcement: the section at ${formatTime(segment.startTime)}.`
      );
    });

  // DIAAT-332: a switch reloads the tab, which would cancel the upload.
  const [uploadingBaseline, setUploadingBaseline] = useState(false);
  const [addingAudio, setAddingAudio] = useState(false);
  useJurisdictionSwitchGuard({
    busy: uploadingBaseline || addingAudio,
    unsaved: false,
  });

  const uploadBaseline = async (dayId: string, file: File) => {
    setUploadingBaseline(true);
    try {
      await enqueue(() => sendBaseline(dayId, file));
    } finally {
      setUploadingBaseline(false);
    }
  };

  const sendBaseline = async (dayId: string, file: File) => {
    // The raw file, as exactly application/octet-stream, not
    // multipart/form-data: the only shape Front Door's WAF lets through to
    // this path (lib/recording/upload-contract.ts). The route handler builds
    // the multipart request to the API (app/api/jobs/[jobId]/baseline).
    const response = await recordingFetch(
      apiPath(`/api/jobs/${dayId}/baseline`),
      {
        method: "POST",
        headers: rawUploadHeaders(file),
        body: file,
      }
    );
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(
        body?.error ??
          `Failed to upload baseline transcript: ${response.status}`
      );
    }
    const body = await response.json();
    applyJob(body.job as TranscriptionJob);
  };

  // Only when the page cannot follow a change on its own.
  const reloadHearing = async () => {
    const response = await recordingFetch(
      apiPath(`/api/hearings/${hearingId}?transcripts=false`),
      { cache: "no-store" }
    );
    if (!response.ok)
      throw new Error(`Hearing reload failed: ${response.status}`);
    const body = await response.json();
    applyHearing(
      withLoadedTranscripts(body.hearing as Hearing, hearingRef.current)
    );
  };

  // Queued: each answer reorders every day, so they must apply in order.
  const changeDate = (day: HearingDay, hearingDate: string) =>
    enqueue(() => sendDate(day, hearingDate));

  const sendDate = async (day: HearingDay, hearingDate: string) => {
    const response = await recordingFetch(
      apiPath(`/api/jobs/${day.id}/hearing-date`),
      patchJson({ hearingDate })
    );
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        body?.error ?? "The date could not be changed. Try again."
      );
    }
    const next = withSummaryDates(
      hearingRef.current,
      body.hearing as HearingSummary
    );
    if (next) applyHearing(next);
    else await reloadHearing();
  };

  const changeCaseReference = (caseReference: string) =>
    enqueue(async () => {
      const response = await recordingFetch(
        apiPath(`/api/hearings/${hearingId}/case-reference`),
        patchJson({ caseReference })
      );
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          body?.error ?? "The case reference could not be changed. Try again."
        );
      }
      applyHearing({
        ...hearingRef.current,
        caseReference: (body.hearing as HearingSummary).caseReference,
      });
    });

  const deleteDay = async (day: HearingDay) => {
    const response = await recordingFetch(apiPath(`/api/jobs/${day.id}`), {
      method: "DELETE",
    });
    answered();
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(
        body?.error ?? "The recording could not be deleted. Try again."
      );
    }
    applyHearing(withoutDay(hearingRef.current, day.id));
    setDaySelection((current) => (current === day.id ? ALL_DAYS : current));
  };

  const addDay = (job: TranscriptionJob) => {
    applyHearing(withNewDay(hearingRef.current, job));
    answered();
  };

  // A day still being prepared or transcribed is asked for again on its own,
  // as before hearings: a hearing read would be audited as a view each time.
  useEffect(() => {
    const id = setInterval(async () => {
      for (const day of hearingRef.current.days.filter(isInFlight)) {
        try {
          const response = await recordingFetch(
            apiPath(`/api/jobs/${day.id}`),
            {
              cache: "no-store",
            }
          );
          if (!response.ok) continue;
          const body = await response.json();
          applyJob(body.job as TranscriptionJob);
        } catch (err) {
          console.error("Failed to refresh job status", err);
        }
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [applyJob]);

  const backLink = (
    <Link
      href={RECORDING_HOME}
      className="inline-flex items-center gap-1 text-sm text-primary hover:underline mb-4"
    >
      <ChevronLeft className="size-4" />
      Back to hearing list
    </Link>
  );

  const caseReferenceLine = (spacing: string) => (
    <div className={spacing}>
      <ChangeCaseReference
        caseReference={hearing.caseReference}
        onSave={changeCaseReference}
      />
    </div>
  );

  const onlyDay = days[0];
  const onlyDayStarted = startTime(onlyDay);
  const dateLine = !severalDays && (
    <div className="flex flex-wrap items-center gap-3 mb-6 text-sm">
      <span>
        Date of the hearing:{" "}
        <span className="font-medium">
          {formatHearingDate(onlyDay.hearingDate)}
        </span>
        {onlyDayStarted && <> · started {onlyDayStarted}</>}
      </span>
      {multiDayHearings && (
        <ChangeHearingDate
          day={onlyDay}
          onSave={(date) => changeDate(onlyDay, date)}
        />
      )}
    </div>
  );

  // Keyed, so the conversation is kept when the layout switches.
  const askPanel = hearingAssistant && (
    <AskPanel
      key="ask"
      hearingId={hearingId}
      caseReference={hearing.caseReference}
      transcriptReady={days.some((day) => day.status === "COMPLETED")}
      severalDays={severalDays}
      judgeMoveCount={judgeMoveCount}
      onShowPassage={showAskPassage}
      findReply={askReplyTo}
      onStartAgain={forgetAskPassage}
    />
  );

  const addAudio = multiDayHearings && (
    <AddAudioPanel
      key="add-audio"
      hearingId={hearingId}
      onAdded={addDay}
      onBusyChange={setAddingAudio}
    />
  );

  if (!severalDays && !hasTranscript(onlyDay)) {
    const job = onlyDay;
    return (
      <main className="min-h-screen bg-background">
        {askPanel}
        {/* Keyed as in the transcript layout below, with the header in the
            same order and the add-audio panel keyed, so a change being made
            in the header, or a recording being added, is kept when the page
            switches layout (the transcript arrives, a recording is added or
            deleted). */}
        <div key="hearing" className="max-w-3xl mx-auto px-4 py-6">
          {backLink}

          <p className="text-sm text-primary mb-1">{hearing.tribunal}</p>
          <h1 className="text-3xl font-bold mb-1 wrap-anywhere">
            {hearing.caseReference}
          </h1>
          {caseReferenceLine("mb-4")}
          {dateLine}

          <div className="flex items-center gap-3 mb-6">
            <JobStatusBadge status={job.status} />
            <span className="text-sm text-muted-foreground">
              {job.audioFileName}
            </span>
          </div>

          {(job.status === "PENDING" || job.status === "PROCESSING") && (
            <div className="border border-border rounded-lg p-6 space-y-4">
              {/* DIAAT-408: PENDING is a job whose recording is still being prepared (converted and, over 240 minutes, split) before it is sent for transcription: no audio to play yet, and no new status for it. */}
              <p className="text-muted-foreground">
                {job.status === "PENDING"
                  ? "Your recording is being prepared for transcription. A long recording can take a few minutes. This page updates automatically — no need to refresh."
                  : "Transcription is still in progress. This page updates automatically — no need to refresh."}
              </p>
              <JobProgress job={job} />
            </div>
          )}

          {job.status === "FAILED" && (
            <div className="border border-destructive/30 bg-destructive/5 rounded-lg p-6">
              <p className="font-medium text-destructive mb-2">
                Transcription failed
              </p>
              <p className="text-sm text-muted-foreground">
                {job.errorMessage ?? "An unknown error occurred."}
              </p>
            </div>
          )}

          {awaitingTranscript(job) && (
            <div className="border border-border rounded-lg">
              <DayTranscriptNotLoaded
                day={job}
                loading={!failedDayIds.has(job.id)}
                failed={failedDayIds.has(job.id)}
                onLoad={() => openDay(job.id)}
              />
            </div>
          )}

          {job.status === "COMPLETED" &&
            !job.segments &&
            !awaitingTranscript(job) && (
              <div className="border border-border rounded-lg p-6">
                <p className="text-muted-foreground">
                  This transcript has no content to display.
                </p>
              </div>
            )}

          {addAudio}
        </div>
      </main>
    );
  }

  const withTranscripts = days.filter(hasTranscript);
  // Totals over the whole hearing only once every day's transcript is here.
  const everyTranscriptLoaded = !days.some(awaitingTranscript);
  const totalDuration = (activeDay.segments ?? []).reduce(
    (max, s) => Math.max(max, s.startTime + s.duration),
    0
  );
  // An announcement is not a segment of the hearing (DIAAT-458).
  const segmentCount = withTranscripts.reduce(
    (n, day) => n + day.segments.filter((s) => !isAnnouncement(s)).length,
    0
  );
  // Cheap count — just sum the per-segment history lengths. Avoids the
  // full flatten+sort (buildModificationHistory) on every render, since
  // this runs even while the section is collapsed and the transcript page
  // re-renders frequently (audio position updates).
  const modificationCount = withTranscripts.reduce(
    (n, day) =>
      n +
      day.segments.reduce((m, s) => m + (s.correctionHistory?.length ?? 0), 0),
    0
  );

  // Whether the transcript actually renders at least one low-confidence
  // highlight, mirroring TranscriptSegment's own gating: a segment only
  // highlights words when it renders word-by-word (no whole-segment
  // correctedText), hasn't been accepted as-is, and has a word below the
  // threshold. Gate the "review" caption on this — not merely on accuracy
  // — so it never shows when nothing is highlighted (segments without words,
  // or all highlights cleared/accepted/corrected) (DIAAT-249 review).
  const hasLowConfidenceHighlights = withTranscripts.some((day) => {
    const threshold = highlightThresholdOf(day);
    return (
      threshold !== undefined &&
      day.segments.some(
        (s) =>
          s.correctedText === undefined &&
          !s.accepted &&
          (s.words?.some((w) => w.confidence < threshold) ?? false)
      )
    );
  });

  const renderSegments = (
    day: HearingDay & { segments: NonNullable<HearingDay["segments"]> }
  ) => {
    const canSeek = audioAvailable || day.id !== activeDay.id;
    const dayMarks = search.marksFor(day.id);
    const playingAt = (start: number, end: number) =>
      playing && day.id === activeDay.id && position >= start && position < end;
    return transcriptRows(day.segments).map((row) => {
      if ("announcements" in row) {
        const run = row.announcements;
        return (
          <AnnouncementRow
            key={run[0].id}
            segments={run}
            onSeek={canSeek ? (time) => seekDay(day.id, time) : undefined}
            onMarkSpeech={
              transcriptAnnouncements
                ? (line) => markSpeech(day.id, line)
                : undefined
            }
            onMarkAllSpeech={
              transcriptAnnouncements
                ? () => markAllSpeech(day.id, run)
                : undefined
            }
            markPending={saving}
            activeTime={
              playingAt(runStart(run), runEnd(run)) ? position : undefined
            }
          />
        );
      }
      const { segment, previous, next } = row;
      const isActive = playingAt(
        segment.startTime,
        segment.startTime + segment.duration
      );
      return (
        <TranscriptSegment
          key={segment.id}
          segment={segment}
          fromAsk={askMark?.dayId === day.id && askMarkRowId === segment.id}
          onSeek={canSeek ? (time) => seekDay(day.id, time) : undefined}
          onCorrect={(text) =>
            segmentAction(
              day.id,
              segment.id,
              "",
              patchJson({ correctedText: text })
            )
          }
          onCorrectRange={(start, end, text) =>
            segmentAction(
              day.id,
              segment.id,
              "/words",
              patchJson({
                startWordIndex: start,
                endWordIndex: end,
                correctedText: text,
              })
            )
          }
          onRollback={() =>
            segmentAction(day.id, segment.id, "/rollback", { method: "POST" })
          }
          onRollbackToHistory={(historyIndex) =>
            segmentAction(
              day.id,
              segment.id,
              `/history/${historyIndex}/rollback`,
              { method: "POST" }
            )
          }
          onAccept={() =>
            segmentAction(day.id, segment.id, "/accept", { method: "POST" })
          }
          onCombinePrevious={
            previous
              ? () => combine(day.id, previous.id, segment.id)
              : undefined
          }
          onCombineNext={
            next ? () => combine(day.id, segment.id, next.id) : undefined
          }
          onMarkAnnouncement={
            transcriptAnnouncements
              ? () => markAnnouncement(day.id, segment)
              : undefined
          }
          markPending={saving}
          combinePending={saving}
          editsPaused={holding}
          needsReview={day.lowConfidenceSegments?.some(
            (item) =>
              item.startTime === segment.startTime &&
              item.speaker === segment.speaker
          )}
          onRenameSpeaker={(speaker, applyToAll) =>
            segmentAction(
              day.id,
              segment.id,
              "/speaker",
              patchJson({ speaker, applyToAll })
            )
          }
          isActive={isActive}
          getCurrentTime={getCurrentTime}
          syncHighlight={syncHighlight}
          lowConfidenceThreshold={highlightThresholdOf(day)}
          searchMarks={dayMarks?.get(segment.id)}
        />
      );
    });
  };

  const dayLabels = severalDays
    ? Object.fromEntries(days.map((day) => [day.id, dayName(day)]))
    : undefined;

  const searchingPlace = days.findIndex(
    (day) => day.id === search.searchingDayId
  );

  return (
    <main className="min-h-screen bg-background">
      {askPanel}
      {activeDayPlayable && (
        <audio
          ref={attachAudioRef}
          src={audioSrc}
          preload="metadata"
          className="hidden"
        >
          <track kind="captions" />
        </audio>
      )}

      <div ref={stickyRef} className="sticky top-[var(--pinned-top)] z-10">
        {activeDayPlayable &&
          (audioAvailable ? (
            <AudioPlayerBar
              duration={audioDuration || totalDuration}
              position={position}
              playing={playing}
              onTogglePlay={togglePlay}
              onSeek={(time) => {
                dropSearchJumps();
                seekTo(time);
              }}
              onSpeedChange={(speed) => {
                if (audioElRef.current) audioElRef.current.playbackRate = speed;
              }}
              syncHighlight={syncHighlight}
              onToggleSyncHighlight={toggleSyncHighlight}
            />
          ) : (
            <div className="bg-white border-b border-border px-4 py-3 text-sm text-muted-foreground">
              {severalDays
                ? `Audio playback is unavailable for ${dayReference(activeDay)}.`
                : "Audio playback is unavailable for this recording."}
            </div>
          ))}
        <TranscriptSearch
          query={search.query}
          valid={search.valid}
          total={search.total}
          current={search.current}
          complete={search.complete}
          progress={
            searchingPlace >= 0
              ? `Searching ${countUnit(days)} ${searchingPlace + 1} of ${days.length}…`
              : undefined
          }
          problems={searchProblems}
          announcement={
            searchAnnouncement.again
              ? `${searchAnnouncement.text}\u00a0`
              : searchAnnouncement.text
          }
          lines={(from, count) =>
            Array.from({ length: count }, (_, line) => {
              const place = from + line;
              const hit = search.hit(place);
              return {
                key: search.keyOf(place),
                place,
                label: describeHit(hit),
                before: hit.before,
                match: hit.match,
                after: hit.after,
              };
            })
          }
          placeOf={search.placeOf}
          onSearch={startSearch}
          onStep={stepResult}
          onChoose={goToResult}
          onClear={clearSearch}
        />
      </div>

      <div key="hearing" className="max-w-5xl mx-auto px-4 py-6">
        {backLink}

        <p className="text-sm text-primary mb-1">{hearing.tribunal}</p>
        <h1 className="text-3xl font-bold mb-1 wrap-anywhere">
          {hearing.caseReference}
        </h1>
        {caseReferenceLine(dateLine ? "mb-2" : "mb-6")}
        {dateLine}

        <div className="flex gap-6 items-start">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-lg font-semibold">Transcript</h2>
              {everyTranscriptLoaded && (
                <p className="text-sm text-muted-foreground">
                  {segmentCount} segments
                </p>
              )}
            </div>
            {severalDays && (
              <DaySelector
                days={days}
                value={daySelection}
                onChange={chooseDays}
              />
            )}
            {/* Reframe the marking as "review", not "error" (DIAAT-249): an
                underlined word had lower recognition confidence, not a
                confirmed mistake. Only shown when the transcript actually
                renders at least one low-confidence word, so clean/older
                transcripts (or ones where every one was cleared) don't
                show a caption referring to words that aren't there. */}
            {hasLowConfidenceHighlights && (
              <p className="text-sm text-muted-foreground mb-3">
                Words with a dotted underline had lower recognition confidence —
                review and confirm or edit.
              </p>
            )}
            {actionError && (
              <p role="alert" className="text-sm text-destructive mb-3">
                {actionError}
              </p>
            )}
            <p role="status" className="sr-only">
              {actionStatus}
            </p>
            {/* One keyed list for one day or several, so adding or deleting a
                day keeps the other days' segments (and any unsaved edits)
                mounted; only the day headings come and go. */}
            <div className="space-y-4">
              {days.map((day) => (
                <section
                  key={day.id}
                  aria-labelledby={
                    severalDays ? `day-${day.id}-heading` : undefined
                  }
                  className="border border-border rounded-lg overflow-hidden"
                >
                  {severalDays && (
                    <HearingDayHeader
                      day={day}
                      selected={day.id === activeDay.id}
                      onSelect={
                        mayHaveTranscript(day)
                          ? () => openDay(day.id)
                          : undefined
                      }
                      onChangeDate={
                        multiDayHearings
                          ? (date) => changeDate(day, date)
                          : undefined
                      }
                      onDelete={
                        multiDayHearings ? () => deleteDay(day) : undefined
                      }
                    />
                  )}
                  {/* Hidden rather than unmounted, so a collapsed day keeps
                      its segments' state. */}
                  <div
                    id={dayTranscriptId(day)}
                    hidden={!shownDays.has(day.id)}
                  >
                    {hasTranscript(day) ? (
                      <div
                        data-day-id={day.id}
                        className="divide-y divide-border"
                      >
                        {renderSegments(day)}
                      </div>
                    ) : awaitingTranscript(day) ? (
                      <DayTranscriptNotLoaded
                        day={day}
                        loading={
                          day.id === dayToLoad ||
                          loadingShown.has(day.id) ||
                          (searchLoadsActiveDay && day.id === activeDay.id)
                        }
                        failed={failedDayIds.has(day.id)}
                        onLoad={() => openDay(day.id)}
                      />
                    ) : (
                      <DayWithoutTranscript day={day} />
                    )}
                  </div>
                </section>
              ))}
            </div>
          </div>

          {/* Sidebar (right) — the selected day's, omitted when the backend
              hasn't returned any confidence-scored segments for it (e.g. an
              older job predating this feature). Sticky so it stays in view
              while scrolling a long transcript (potentially ~15,000 words):
              the `top` offset clears the sticky player and search strip above it,
              and `max-h`/`overflow-y-auto` keep the panel itself from
              spilling past the bottom of the viewport if it ever has more
              content than fits (e.g. many low-confidence segments). It
              naturally un-sticks once its flex-row parent (as tall as the
              transcript column) runs out, so it doesn't float past the end
              of the transcript. */}
          {activeDay.accuracy && (
            <aside
              ref={sidebarRef}
              className="w-72 shrink-0 space-y-4 sticky top-[calc(var(--sticky-height,4.5rem)_+_0.5rem_+_var(--pinned-top))] max-h-[calc(100vh_-_var(--sticky-height,4.5rem)_-_1.5rem_-_var(--pinned-top))] overflow-y-auto"
            >
              {severalDays && (
                <p className="text-sm font-semibold">{dayName(activeDay)}</p>
              )}
              <TranscriptAccuracy
                accuracy={activeDay.accuracy}
                onUploadBaseline={(file) => uploadBaseline(activeDay.id, file)}
              />
              {activeDay.lowConfidenceSegments &&
                activeDay.lowConfidenceSegments.length > 0 && (
                  <NeedsReviewPanel
                    items={activeDay.lowConfidenceSegments}
                    threshold={activeDay.accuracy.confidenceThreshold}
                    onSeek={(time) => seekAndScrollToSegment(activeDay, time)}
                  />
                )}
            </aside>
          )}
        </div>

        {addAudio}

        {/* Job-level modification history — every correction, rollback and
            accept-all action across all segments in one auditable table
            (DIAAT-230), so the whole transcript's edit history can be
            scanned in one place rather than segment by segment. Collapsed
            by default to keep the transcript the focus. One table per day:
            each day's segments are its own. */}
        <section className="mt-8">
          <button
            type="button"
            onClick={() => setShowModificationHistory((v) => !v)}
            aria-expanded={showModificationHistory}
            className="flex items-center gap-2 text-lg font-semibold hover:text-primary"
          >
            <History className="size-5" />
            Modification history
            {everyTranscriptLoaded && (
              <span className="text-sm font-normal text-muted-foreground">
                ({modificationCount})
              </span>
            )}
            <ChevronDown
              className={cn(
                "size-4 transition-transform",
                showModificationHistory && "rotate-180"
              )}
            />
          </button>
          {showModificationHistory && (
            <div className="mt-3 space-y-4">
              <p className="text-sm text-muted-foreground">
                {everyTranscriptLoaded
                  ? "All correction, rollback and accept-all actions taken on this transcript, newest first."
                  : `Correction, rollback and accept-all actions taken on the ${countUnit(days)}s whose transcript is loaded, newest first. Show another ${countUnit(days)}'s transcript to include its actions.`}
              </p>
              {withTranscripts.map((day) => (
                <div key={day.id}>
                  {severalDays && (
                    <h3 className="mb-2 font-semibold">{dayName(day)}</h3>
                  )}
                  <ModificationHistoryTable
                    job={day}
                    onSeekToSegment={
                      audioAvailable || day.id !== activeDay.id
                        ? (time) => seekAndScrollToSegment(day, time)
                        : undefined
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* DIAAT-395: the hearing's audit history (who did what to it, in
            which role), for a context with recording.audit.read. Separate from
            the per-segment history above, which it leaves alone. */}
        <RecordingHistory
          hearingId={hearingId}
          dayLabels={dayLabels}
          revision={changesAnswered}
        />
      </div>
    </main>
  );
}

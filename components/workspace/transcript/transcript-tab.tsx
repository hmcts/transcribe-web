"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DayTranscriptNotLoaded } from "@/components/recording/transcript/hearing-day-controls";
import { useAskInTranscript } from "@/components/workspace/ask/ask-provider";
import { useWorkspaceExtras } from "@/components/workspace/extras-context";
import { AddAudioCard } from "@/components/workspace/transcript/add-audio-card";
import { AnnouncementPassage } from "@/components/workspace/transcript/announcement-passage";
import { TRANSCRIPT_HEADING_ID } from "@/components/workspace/transcript/day-actions";
import {
  ChangeDate,
  DayChoice,
  DayHeader,
  DayList,
  DayNoTranscript,
  DayNotLoaded,
} from "@/components/workspace/transcript/days";
import { useAskPassage } from "@/components/workspace/transcript/hooks/use-ask-passage";
import { useDayLoading } from "@/components/workspace/transcript/hooks/use-day-loading";
import { useHearingAudio } from "@/components/workspace/transcript/hooks/use-hearing-audio";
import {
  patchJson,
  useSegmentActions,
} from "@/components/workspace/transcript/hooks/use-segment-actions";
import { PassageRow } from "@/components/workspace/transcript/passage-row";
import {
  MOMENT_DAY_GONE,
  MOMENT_PLAY_FAILED,
  usePlayMoment,
} from "@/components/workspace/transcript/play-moment";
import {
  PlayerBar,
  PlayerUnavailable,
} from "@/components/workspace/transcript/player";
import {
  InDecisionBadge,
  QuoteButton,
} from "@/components/workspace/transcript/quote-button";
import {
  FailedState,
  InFlightDays,
  NoRecordingState,
  ProcessingState,
} from "@/components/workspace/transcript/recording-states";
import {
  QUERY_TOO_SHORT,
  type SearchProblem,
  TranscriptSearchStrip,
} from "@/components/workspace/transcript/search-strip";
import { WordsToCheckToolbar } from "@/components/workspace/transcript/toolbar";
import { useProvideTranscriptHandle } from "@/components/workspace/transcript/transcript-handle";
import {
  type HearingState,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useTranscriptSearch } from "@/hooks/use-transcript-search";
import {
  isAnnouncement,
  rowIdOf,
  runEnd,
  runStart,
  transcriptRows,
} from "@/lib/recording/announcements";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { formatHearingDate } from "@/lib/recording/hearing-date";
import {
  ALL_DAYS,
  type DaySelection,
  hasTranscript,
  isInFlight,
  shownDayIds,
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
import {
  type SearchHit,
  searchPattern,
} from "@/lib/recording/transcript-search";
import type {
  Hearing,
  HearingDay,
  HearingSummary,
  TranscriptionJob,
} from "@/lib/recording/types";
import { rawUploadHeaders } from "@/lib/recording/upload-contract";
import {
  countWordsToCheck,
  DEFAULT_WORD_THRESHOLD,
} from "@/lib/recording/words-to-check";
import { scrollBehavior } from "@/lib/scroll-behavior";
import {
  useMultiDayHearings,
  useTranscriptAnnouncements,
} from "@/providers/runtime-flags";

const POLL_INTERVAL_MS = 5000;

/**
 * Keeps the page's scroll padding at the height of the sticky player and search strip, so a result
 * or a row scrolled to, or a focused control, is never hidden behind them (WCAG 2.4.11, AC-X3).
 * It is set on the page's scroll padding, not as state: as state, each change would draw every
 * section again. Taller than half the
 * window (a short one, or zoomed in), they would hide the transcript, so they scroll with the page
 * instead. An open list of results is left out, or opening it would send the strip away. The
 * header's height (and the cookie banner and feedback recording bar above it) is added to the
 * padding as `--chrome-top`, and the block sticks at `--chrome-top`, under the header, not at the
 * window's top (WCAG 2.4.11). Static (too tall to stick, as at 320 px), its height counts as 0, so
 * the padding is `--chrome-top` alone and the header is still cleared.
 *
 * Callback refs, not state, for the same reason.
 */
function useStickyScrollPadding() {
  const stop = useRef<(() => void) | null>(null);
  const stickyRef = useCallback((element: HTMLDivElement | null) => {
    stop.current?.();
    stop.current = null;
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
      const height = `${sticks ? element.offsetHeight : 0}px`;
      page.style.scrollPaddingTop = `calc(${height} + var(--chrome-top))`;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    window.addEventListener("resize", fit);
    stop.current = () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      page.style.scrollPaddingTop = "";
    };
  }, []);
  return { stickyRef };
}

/**
 * The Transcript tab of the hearing workspace (DIAAT-557): a hearing's days, in order, each
 * transcribed on its own, as `HearingDetailView` showed them (DIAAT-428), taking the hearing from
 * the workspace. One <audio> element plays one day at a time, the active day.
 *
 * The hearing comes without transcripts (DIAAT-457): a day's transcript is loaded when the day
 * is selected, as a hearing of several long days can be too big for one response.
 *
 * The page chrome (back link, title, tribunal, case reference, status, the Modification history
 * section and the audit history) is not here: the shell's header and drawers hold it. What the
 * destination units have not built yet stays here, marked: the side panel of the active day's
 * accuracy and words to check (workspace-8, the About drawer). The date line of a one-day hearing
 * stays above the transcript: no day separator holds it (workspace-10).
 */
export function TranscriptTab() {
  const state = useWorkspace()?.state ?? null;
  // A quote's time button asked for a moment: while this tab is open (even before its hearing has
  // loaded) the request waits for it, however long that takes.
  const playMoment = usePlayMoment();
  const askedId = playMoment?.pending?.id ?? null;
  const holdMoment = playMoment?.hold;
  useEffect(() => {
    if (askedId === null || !holdMoment) return;
    return holdMoment(askedId);
  }, [askedId, holdMoment]);
  if (!state) return null;
  // A hearing with no recording is only possible from 2c; the state is built now (workspace-10).
  if (state.hearing.days.length === 0) return <NoRecordingState />;
  return <TranscriptTabBody state={state} />;
}

function TranscriptTabBody({ state }: { state: HearingState }) {
  const multiDayHearings = useMultiDayHearings();
  const transcriptAnnouncements = useTranscriptAnnouncements();
  const {
    hearing,
    hearingRef,
    applyHearing,
    applyJob,
    loadedDayIds,
    setLoadedDayIds,
    failedDayIds,
    setFailedDayIds,
  } = state;
  const awaitingTranscript = (day: HearingDay) =>
    day.status === "COMPLETED" &&
    day.segments === undefined &&
    !loadedDayIds.has(day.id);
  const mayHaveTranscript = (day: HearingDay) =>
    hasTranscript(day) || awaitingTranscript(day);

  const hearingId = hearing.id;
  const days = hearing.days;
  const severalDays = days.length > 1;
  const { stickyRef } = useStickyScrollPadding();
  // The About drawer belongs to the workspace (workspace-8); a tab may still supply its own.
  const extras = useWorkspaceExtras();
  const openAbout = useWorkspace()?.openAbout ?? extras.openAbout;

  const [activeDayId, setActiveDayId] = useState(
    () =>
      (
        hearing.days.find(hasTranscript) ??
        hearing.days.find((day) => day.status === "COMPLETED") ??
        hearing.days[0]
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
  const activeDayPlayable = hasTranscript(activeDay);
  // A fallback that has become the day played is the selection from then on,
  // so a selected day finishing later does not take the player back to it.
  useEffect(() => {
    if (activeDayPlayable && activeDay.id !== activeDayId) {
      setActiveDayId(activeDay.id);
    }
  }, [activeDayPlayable, activeDay.id, activeDayId]);

  const searchDayIds = useRef(new Set<string>());
  const pendingHitRef = useRef<{ hit: SearchHit; play: boolean } | null>(null);
  const jumpToFirstResult = useRef(false);
  const ask = useAskInTranscript();
  const askJumpPending = useRef(false);
  // A day the judge picks, or a place they seek to, takes over from a result
  // the search, or a passage Ask, was still to go to.
  const dropSearchJumps = () => {
    pendingHitRef.current = null;
    jumpToFirstResult.current = false;
    askJumpPending.current = false;
    if (ask) ask.judgeMoves.current += 1;
  };

  const audio = useHearingAudio({
    activeDayId: activeDay.id,
    setActiveDayId,
    beforeSeek: dropSearchJumps,
  });
  const { selectDay, seekDay } = audio;

  const dayLoading = useDayLoading({ applyJob, setFailedDayIds });
  const { loadingDayIds, loadingShown, loadTranscript } = dayLoading;
  const search = useTranscriptSearch(
    days,
    loadingShown,
    loadedDayIds,
    activeDay.id
  );
  dayLoading.takeSearchedJobRef.current = search.takeJob;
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

  // "Needs review" items live in a separate list — jumping to one
  // should also bring its actual transcript segment into view, not just
  // move the audio position.
  const scrollToSegmentAt = (day: HearingDay, time: number) => {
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
      element?.scrollIntoView({
        behavior: scrollBehavior(),
        block: "center",
      });
    }
  };

  const seekAndScrollToSegment = (day: HearingDay, time: number) => {
    showDay(day.id);
    seekDay(day.id, time);
    scrollToSegmentAt(day, time);
  };

  // A quote's time button (DIAAT-545): the same, and playing from there.
  const seekAndPlay = (
    day: HearingDay,
    time: number,
    onResult?: (played: boolean) => void
  ) => {
    showDay(day.id);
    audio.seekAndPlay(day.id, time, onResult);
    scrollToSegmentAt(day, time);
  };

  // Where an answer of Ask was said (DIAAT-535).
  const askPassage = useAskPassage({
    hearing,
    hearingRef,
    audio,
    mark: ask?.passage ?? null,
    setMark: (passage) => ask?.setPassage(passage),
    jumpPending: askJumpPending,
    prepareDay: (dayId) => {
      dropSearchJumps();
      searchDayIds.current.delete(dayId);
      retryTranscript(dayId);
      showDay(dayId);
    },
  });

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

  const {
    actionError,
    actionStatus,
    saving,
    holding,
    changesAnswered,
    answered,
    enqueue,
    segmentAction,
    combine,
    markSpeech,
    markAllSpeech,
    markAnnouncement,
  } = useSegmentActions({ applyJob, hearingRef });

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
      audio.playingOrAboutTo() || pendingHitRef.current?.play === true;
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
      ?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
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

  // What the drawers in the shell reach the tab by (workspace-8): through refs, so the published
  // object only changes with the day and the answered changes, not on every render.
  const renameSpeaker = (dayId: string, segmentId: string, name: string) =>
    segmentAction(
      dayId,
      segmentId,
      "/speaker",
      patchJson({ speaker: name, applyToAll: true })
    );
  const reach = useRef({
    uploadBaseline,
    seekAndScrollToSegment,
    seekAndPlay,
    showPassage: askPassage.showPassage,
    renameSpeaker,
  });
  reach.current = {
    uploadBaseline,
    seekAndScrollToSegment,
    seekAndPlay,
    showPassage: askPassage.showPassage,
    renameSpeaker,
  };
  const handle = useMemo(
    () => ({
      activeDayId: activeDay.id,
      changesAnswered,
      uploadBaseline: (dayId: string, file: File) =>
        reach.current.uploadBaseline(dayId, file),
      renameSpeaker: (dayId: string, segmentId: string, name: string) =>
        reach.current.renameSpeaker(dayId, segmentId, name),
      seekAndScrollToSegment: (day: HearingDay, time: number) =>
        reach.current.seekAndScrollToSegment(day, time),
    }),
    [activeDay.id, changesAnswered]
  );
  useProvideTranscriptHandle(handle);

  // A quote's time button on another tab (DIAAT-545), or Ask on any, asked for a moment: take it once this tab is
  // here. Not done while rendering: showing another day is a synchronous render (`showDay`), so it
  // waits a tick, as a jump to a search result does.
  const playMoment = usePlayMoment();
  const askedMoment = playMoment?.pending ?? null;
  const takeMoment = playMoment?.take;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one request is taken once, by its id
  useEffect(() => {
    if (!askedMoment || !takeMoment) return;
    const timer = setTimeout(() => {
      const moment = takeMoment(askedMoment.id);
      if (!moment) return;
      if ("passage" in moment) {
        // Ask says itself what it has gone to; only a recording deleted since is left to say.
        if (!reach.current.showPassage(moment.passage, moment.play)) {
          announceSearch(MOMENT_DAY_GONE);
        }
        return;
      }
      const day = hearingRef.current.days.find((d) => d.id === moment.jobId);
      if (!day) {
        announceSearch(MOMENT_DAY_GONE);
        return;
      }
      // "Playing" is said once the audio has started; if it could not, that is said instead.
      reach.current.seekAndPlay(day, moment.time, (played) =>
        announceSearch(played ? moment.announce : MOMENT_PLAY_FAILED)
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [askedMoment?.id, takeMoment]);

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
  }, [applyJob, hearingRef]);

  const onlyDay = days[0];
  const onlyDayStarted = startTime(onlyDay);
  // The date of a one-day hearing has no day separator to sit in, so its line (and "Change date",
  // which opens the same dialog as the separator's menu) stays above the transcript (BD-workspace-10-2).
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
        <ChangeDate
          day={onlyDay}
          onSave={(date) => changeDate(onlyDay, date)}
        />
      )}
    </div>
  );

  const addAudio = multiDayHearings && (
    <AddAudioCard
      key="add-audio"
      hearingId={hearingId}
      onAdded={addDay}
      onBusyChange={setAddingAudio}
    />
  );

  if (!severalDays && !hasTranscript(onlyDay)) {
    const job = onlyDay;
    return (
      <div data-slot="transcript-tab">
        {/* Keyed as in the transcript layout below, with the date line in the
            same order and the add-audio panel keyed, so a change being made
            there, or a recording being added, is kept when the tab switches
            layout (the transcript arrives, a recording is added or deleted). */}
        <div key="hearing" className="max-w-3xl mx-auto px-4 py-6">
          {dateLine}

          <div className="flex items-center gap-3 mb-6">
            <span className="text-sm text-muted-foreground">
              {job.audioFileName}
            </span>
          </div>

          {(job.status === "PENDING" || job.status === "PROCESSING") && (
            // DIAAT-408: PENDING is a job whose recording is still being prepared (converted and,
            // over 240 minutes, split) before it is sent for transcription: no audio to play yet.
            <ProcessingState job={job} />
          )}

          {job.status === "FAILED" && (
            <FailedState job={job} hearingId={hearingId} />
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
      </div>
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

  // Backend threshold is a 0-100 percent; the per-word highlight compares
  // against a 0-1 ratio. Keep them in sync so highlights match the backend
  // "needs review" list even under an env override.
  const highlightThresholdOf = (day: HearingDay) =>
    day.accuracy ? day.accuracy.confidenceThreshold / 100 : undefined;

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

  // The words still underlined in the days shown (DIAAT-557), counted as the passages draw them.
  const daysShown = days.filter((day) => shownDays.has(day.id));
  const wordsToCheck = daysShown.reduce(
    (total, day) =>
      total +
      countWordsToCheck(
        day.segments,
        highlightThresholdOf(day) ?? DEFAULT_WORD_THRESHOLD
      ),
    0
  );
  // Only a transcript that has been read can say its words are all checked: a day still being
  // transcribed, failed or not opened yet has said nothing.
  const wordsCountComplete = daysShown.every(hasTranscript);

  const renderSegments = (
    day: HearingDay & { segments: NonNullable<HearingDay["segments"]> }
  ) => {
    const canSeek = audio.audioAvailable || day.id !== activeDay.id;
    const dayMarks = search.marksFor(day.id);
    // The time beside a passage is named "Play from 0:52", so it plays.
    const playFrom = canSeek
      ? (time: number) => audio.seekAndPlay(day.id, time)
      : undefined;
    // Speaker names are kept per day (DIAAT-428): the rename dialog counts this day's passages.
    const passagesBySpeaker = new Map<string, number>();
    for (const item of day.segments) {
      passagesBySpeaker.set(
        item.speaker,
        (passagesBySpeaker.get(item.speaker) ?? 0) + 1
      );
    }
    const playingAt = (start: number, end: number) =>
      audio.playing &&
      day.id === activeDay.id &&
      audio.position >= start &&
      audio.position < end;
    return transcriptRows(day.segments).map((row) => {
      if ("announcements" in row) {
        const run = row.announcements;
        return (
          <AnnouncementPassage
            key={run[0].id}
            segments={run}
            onSeek={playFrom}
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
              playingAt(runStart(run), runEnd(run)) ? audio.position : undefined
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
        <PassageRow
          key={segment.id}
          segment={segment}
          onSeek={playFrom}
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
          fromAsk={askPassage.isMarked(day.id, segment.id)}
          getCurrentTime={audio.getCurrentTime}
          syncHighlight={audio.syncHighlight}
          lowConfidenceThreshold={highlightThresholdOf(day)}
          searchMarks={dayMarks?.get(segment.id)}
          speakerPassageCount={passagesBySpeaker.get(segment.speaker) ?? 1}
          multiDay={severalDays}
          dayName={severalDays ? dayName(day) : undefined}
          changedBy={day.caller}
          actions={
            <QuoteButton
              jobId={day.id}
              segmentId={segment.id}
              time={segment.startTime}
              dayLabel={severalDays ? dayName(day) : undefined}
            />
          }
          badges={<InDecisionBadge jobId={day.id} segmentId={segment.id} />}
        />
      );
    });
  };

  const searchingPlace = days.findIndex(
    (day) => day.id === search.searchingDayId
  );

  return (
    <div data-slot="transcript-tab">
      {activeDayPlayable && (
        <audio
          ref={audio.attachAudioRef}
          src={audio.audioSrc}
          preload="metadata"
          className="hidden"
        >
          <track kind="captions" />
        </audio>
      )}

      <div ref={stickyRef} className="sticky top-[var(--chrome-top)] z-10">
        {activeDayPlayable &&
          (audio.audioAvailable ? (
            <PlayerBar
              duration={audio.audioDuration || totalDuration}
              position={audio.position}
              playing={audio.playing}
              onTogglePlay={audio.togglePlay}
              onSeek={(time) => {
                dropSearchJumps();
                audio.seekTo(time);
              }}
              onSpeedChange={audio.setSpeed}
              syncHighlight={audio.syncHighlight}
              onToggleSyncHighlight={audio.toggleSyncHighlight}
            />
          ) : (
            <PlayerUnavailable
              text={
                severalDays
                  ? `Audio playback is unavailable for ${dayReference(activeDay)}.`
                  : "Audio playback is unavailable for this recording."
              }
            />
          ))}
        <TranscriptSearchStrip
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
              ? `${searchAnnouncement.text} `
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
        {dateLine}

        <div className="flex gap-6 items-start">
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-1">
              <h2
                id={TRANSCRIPT_HEADING_ID}
                tabIndex={-1}
                className="text-lg font-semibold focus:outline-none"
              >
                Transcript
              </h2>
              {everyTranscriptLoaded && (
                <p className="text-sm text-muted-foreground">
                  {segmentCount} segments
                </p>
              )}
            </div>
            {/* A day being transcribed while others can be read: they stay readable, searchable and
                playable (D9), and this says what is going on. */}
            {severalDays && days.some(mayHaveTranscript) && (
              <InFlightDays days={days.filter(isInFlight)} />
            )}
            {severalDays && (
              <DayChoice
                days={days}
                value={daySelection}
                onChange={chooseDays}
              />
            )}
            {daysShown.length > 0 && (
              <div className="mb-2">
                <WordsToCheckToolbar
                  count={wordsToCheck}
                  complete={wordsCountComplete}
                />
              </div>
            )}
            {/* Reframe the marking as "review", not "error" (DIAAT-249): an
                underlined word had lower recognition confidence, not a
                confirmed mistake. Only shown when the transcript actually
                renders at least one low-confidence word, so clean/older
                transcripts (or ones where every one was cleared) don't
                show a caption referring to words that aren't there. */}
            {hasLowConfidenceHighlights && (
              <p className="text-sm text-muted-foreground mb-3">
                Words with a dotted underline had lower recognition confidence.
                Check them, then confirm or edit. Corrected words have a solid
                underline.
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
            <DayList
              days={days}
              severalDays={severalDays}
              shownDays={shownDays}
              renderHeader={(day) => (
                <DayHeader
                  day={day}
                  selected={day.id === activeDay.id}
                  onSelect={
                    mayHaveTranscript(day) ? () => openDay(day.id) : undefined
                  }
                  onChangeDate={
                    multiDayHearings
                      ? (date) => changeDate(day, date)
                      : undefined
                  }
                  onDelete={multiDayHearings ? () => deleteDay(day) : undefined}
                />
              )}
              renderBody={(day) =>
                hasTranscript(day) ? (
                  <div data-day-id={day.id} className="divide-y divide-border">
                    {renderSegments(day)}
                  </div>
                ) : awaitingTranscript(day) ? (
                  <DayNotLoaded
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
                  <DayNoTranscript day={day} />
                )
              }
            />
            {/* Always shown (S-3.8): the transcript is the machine's, not the record. */}
            <p
              data-slot="transcript-footer"
              className="mt-3 text-sm text-muted-foreground"
            >
              Generated automatically
              {activeDay.accuracy
                ? `, ${Math.round(activeDay.accuracy.confidenceScore)}% average word confidence${severalDays ? ` for ${dayName(activeDay)}` : ""}`
                : ""}
              . It is not the official record of proceedings.
              {openAbout && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="inline-flex min-h-6 items-center rounded underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={openAbout}
                  >
                    About this recording
                  </button>
                </>
              )}
            </p>
          </div>
        </div>

        {addAudio}
      </div>
    </div>
  );
}

"use client";

import { type MutableRefObject, useEffect } from "react";
import type { useHearingAudio } from "@/components/workspace/transcript/hooks/use-hearing-audio";
import type { AskSource } from "@/lib/ask/answer";
import { type AskPassage, passageOf, segmentOf } from "@/lib/ask/passages";
import { rowIdOf } from "@/lib/recording/announcements";
import { hasTranscript } from "@/lib/recording/hearing-days";
import type { Hearing } from "@/lib/recording/types";
import { scrollBehavior } from "@/lib/scroll-behavior";

interface Options {
  hearing: Hearing;
  hearingRef: MutableRefObject<Hearing>;
  audio: Pick<ReturnType<typeof useHearingAudio>, "goToPassage">;
  /** The passage marked "From Ask", if one is. */
  mark: AskPassage | null;
  setMark: (passage: AskPassage) => void;
  /** Whether the mark is still to be scrolled to. The page clears it when the judge goes elsewhere. */
  jumpPending: MutableRefObject<boolean>;
  /** Shows the day, loads its transcript if need be, and drops a search jump still waiting. */
  prepareDay: (dayId: string) => void;
}

/**
 * Showing a passage an answer names (DIAAT-535), for the old hearing page and the workspace's
 * Transcript tab alike: its day opens, its section is marked and scrolled to once it is drawn, and
 * it plays when asked to.
 */
export function useAskPassage({
  hearing,
  hearingRef,
  audio,
  mark,
  setMark,
  jumpPending,
  prepareDay,
}: Options) {
  /** Null: the passage's day is not in the hearing now. */
  const showPassage = (
    source: AskSource,
    play: boolean
  ): "playing" | "showing" | null => {
    if (!hearingRef.current.days.some((d) => d.id === source.dayId))
      return null;
    prepareDay(source.dayId);
    const passage = passageOf(source);
    const plays = audio.goToPassage(passage.dayId, passage.time, play, () => {
      const day = hearingRef.current.days.find((d) => d.id === passage.dayId);
      const segment =
        day && hasTranscript(day) && segmentOf(day.segments, passage);
      return segment && segment.duration > 0
        ? segment.startTime + segment.duration
        : undefined;
    });
    jumpPending.current = true;
    setMark(passage);
    return plays ? "playing" : "showing";
  };

  const markedRowId = (() => {
    if (!mark) return null;
    const day = hearing.days.find((d) => d.id === mark.dayId);
    if (!day || !hasTranscript(day)) return null;
    const segment = segmentOf(day.segments, mark);
    return segment ? rowIdOf(day.segments, segment) : null;
  })();

  // After every render, until the row is on the page: its day may still be loading.
  useEffect(() => {
    if (!mark || !markedRowId || !jumpPending.current) return;
    const list = document.querySelector(`[data-day-id="${mark.dayId}"]`);
    const row = Array.from(list?.querySelectorAll("[id]") ?? []).find(
      (el) => el.id === markedRowId
    );
    if (!row) return;
    jumpPending.current = false;
    row.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  });

  const isMarked = (dayId: string, segmentId: string) =>
    mark?.dayId === dayId && markedRowId === segmentId;

  return { showPassage, isMarked };
}

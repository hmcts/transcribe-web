"use client";

import { useEffect, useRef, useState } from "react";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import {
  type HeardLine,
  isAnnouncement,
  runStart,
  transcriptRows,
} from "@/lib/recording/announcements";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { formatTime } from "@/lib/recording/mock-data";
import type {
  Hearing,
  TranscriptSegment as Segment,
  TranscriptionJob,
} from "@/lib/recording/types";

export const SECTION_GONE =
  "This section has changed since the transcript was loaded: it may have been combined with another, for example in another tab. Reload the page to see the latest transcript.";
export const OUT_OF_DATE =
  "This page is out of date, so that change cannot be made. Reload the page to see the latest transcript.";
export const ACTION_FAILED = "That change could not be saved. Try again.";
export const PART_MARKED =
  "Only some of the announcements were marked as speech: the rest could not be saved. Try again.";

export const patchJson = (body: unknown): RequestInit => ({
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

function focusIn(
  dayId: string,
  segmentId: string | undefined,
  control: string
) {
  // Not when the person has moved to another control while it was saving.
  const active = document.activeElement;
  if (active && active !== document.body) return;
  const list = document.querySelector(`[data-day-id="${dayId}"]`);
  const row = Array.from(list?.querySelectorAll("[id]") ?? []).find(
    (el) => el.id === segmentId
  );
  row?.querySelector<HTMLElement>(control)?.focus();
}

interface UseSegmentActionsOptions {
  /** A job as the API answered a change: the day takes it. */
  applyJob: (job: TranscriptionJob) => void;
  /** Always the latest hearing, for what must be read after an await. */
  hearingRef: React.MutableRefObject<Hearing>;
}

/**
 * Every change made to a transcript's sections (DIAAT-230, 458): corrections, accept, rollback,
 * speaker rename, combine, and marking as speech or as an announcement. Moved out of
 * `HearingDetailView` with the same behaviour, so the legacy page and the workspace's Transcript
 * tab run one implementation.
 *
 * Every request is queued one at a time, so a slower answer never puts back an older copy of the
 * transcript, and holds off a jurisdiction switch until it is done.
 */
export function useSegmentActions({
  applyJob,
  hearingRef,
}: UseSegmentActionsOptions) {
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
  const enqueue = <T>(request: () => Promise<T>): Promise<T> => {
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

  return {
    actionError,
    actionStatus,
    saving,
    /** Marking or combining is under way: edits are paused (`editsPaused`). */
    holding,
    changesAnswered,
    answered,
    enqueue,
    segmentAction,
    combine,
    markSpeech,
    markAllSpeech,
    markAnnouncement,
  };
}

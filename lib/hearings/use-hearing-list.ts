"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";
import {
  useDictationEnabled,
  useHearingWorkspace,
  useRedesignFlag,
} from "@/providers/runtime-flags";
import { useTranscripts } from "@/providers/transcripts";
import {
  buildHearingItems,
  type HearingSources,
  sourcesOf,
} from "./list-model";
import { withAccessibleNames } from "./names";
import { buildSummaryItems } from "./summary-adapter";
import type { HearingListItem } from "./types";
import { useHearingSummary } from "./use-hearing-summary";
import { useRecordingHearings } from "./use-recording-hearings";

// DIAAT-548a, D20: the hearing list, from two live sources shown as separate
// rows. A source that is off, unused or failed never takes the other down.
//
// DIAAT-549b, D29 (Phase 2): for a user with `hearing.own`, with
// `redesign_hearings` on, the list is the hearing summary API: one read, the
// full status vocabulary, no request per row. When that endpoint is absent
// (404, 403) or its first read fails, the two live sources above are used as
// before, so the list is never empty for want of it.
//
// The summary has no audio file names, upload time, stage or error text yet (BD-hearings-13-1),
// so the Phase 1 recordings list is still read beside it, once per load (never one request per
// row), only to fill those in on a hearing row by id. A failed read of it costs the enrichment
// and nothing else: it never marks a source as failed while the summary is in use.

export interface HearingList {
  items: HearingListItem[];
  /** True until every source that is in use has loaded once. */
  loading: boolean;
  sources: HearingSources;
  /**
   * The rows come from the hearing summary API (D29), so every status of the
   * vocabulary can occur, including "Ready to issue". False for the Phase 1 sources.
   */
  fullVocabulary: boolean;
  /** Loads the sources again (the "Try again" of a failed source). */
  refresh: () => Promise<void>;
}

/**
 * `enabled` false stops the recording fetch (and its polling): a global
 * consumer, the palette, passes whether it is open. Dictations come from the
 * transcripts provider, which the app already loads, so they cost nothing.
 */
export function useHearingList(
  options: { enabled?: boolean } = {}
): HearingList {
  const enabled = options.enabled ?? true;
  const { can } = useAccess();
  const dictationEnabled = useDictationEnabled();
  // A recording row opens the workspace with `hearing_workspace` on (DIAAT-556, D18): not the old
  // page, which would send it on with a redirect hop.
  const workspaceOn = useHearingWorkspace();
  const { hasHearingRecordings } = useJurisdiction();
  const { transcriptsMetadata, isLoading, metadataError, refreshMetadata } =
    useTranscripts();

  const canDictate = can("dictation.use");
  const canOwnRecordings = can("recording.own");
  const recordingsInUse = canOwnRecordings && hasHearingRecordings;

  // Phase 2: the summary API, only for a user who has `hearing.own` (a Judge) and only with the
  // list flag on. `unavailable` (the endpoint is not there, or its first read failed) means Phase 1.
  const summaryFlag = useRedesignFlag("redesign_hearings");
  const summaryAsked = enabled && summaryFlag === true && can("hearing.own");
  const summary = useHearingSummary(summaryAsked);
  const summaryActive = summaryAsked && summary.load !== "unavailable";
  const fullVocabulary = summaryActive && summary.load === "ready";

  // Phase 1's recordings list: the rows themselves without the summary, and with it the extra
  // facts the summary lacks (file names for the search, the job's stage and estimate, the date
  // range, the error text). One list request either way, so a fallback to Phase 1 reuses it.
  const recordings = useRecordingHearings(enabled && recordingsInUse);
  // The provider reports a failed metadata load, so a dictation source can
  // report "error" too. With the summary, a failed later read of it is the
  // recording source's failure alone: the dictation list is the provider's.
  const sources = sourcesOf({
    canDictate,
    dictationEnabled,
    dictationFailed: metadataError ?? false,
    canOwnRecordings,
    hasHearingRecordings,
    recordingFailed: summaryActive ? summary.error : recordings.error,
  });

  // A failed dictation load keeps whatever was loaded before (the notice says
  // the list may be incomplete); only an off or unused source lists nothing.
  const dictationListed =
    sources.dictation === "ok" || sources.dictation === "error";

  // The summary's dictation rows borrow the live row (tags, document, the preview sheet's data)
  // from the transcripts provider, which the app loads anyway.
  const liveDictations = useMemo(
    () => new Map(transcriptsMetadata.map((meeting) => [meeting.id, meeting])),
    [transcriptsMetadata]
  );

  const liveRecordings = useMemo(
    () =>
      new Map(recordings.hearings.map((hearing) => [hearing.row.id, hearing])),
    [recordings.hearings]
  );

  const items = useMemo(() => {
    const built = summaryActive
      ? buildSummaryItems(
          summary.items.filter(
            (item) => item.kind !== "dictation" || dictationListed
          ),
          {
            dictations: liveDictations,
            recordings: liveRecordings,
            now: new Date(),
            workspaceOn,
          }
        )
      : buildHearingItems({
          dictations: dictationListed ? transcriptsMetadata : [],
          recordings: recordings.hearings,
          now: new Date(),
          workspaceOn,
        });
    // Said once for the whole list, so a name is unique across the pages and the filters.
    return withAccessibleNames(built);
  }, [
    summaryActive,
    summary.items,
    dictationListed,
    liveDictations,
    liveRecordings,
    transcriptsMetadata,
    recordings.hearings,
    workspaceOn,
  ]);

  // A dictation was submitted, deleted or marked issued (the provider's list changed): the
  // summary is read again, so its status follows. Not on every provider poll: only on a change.
  const dictationSignature = useMemo(
    () =>
      transcriptsMetadata
        .map(
          (meeting) =>
            `${meeting.id}|${(meeting.tags ?? []).join(",")}|${meeting.is_showable_in_ui}`
        )
        .join(";"),
    [transcriptsMetadata]
  );
  const lastSignature = useRef(dictationSignature);
  const refreshSummary = summary.refresh;
  useEffect(() => {
    if (lastSignature.current === dictationSignature) return;
    lastSignature.current = dictationSignature;
    if (fullVocabulary) void refreshSummary();
  }, [dictationSignature, fullVocabulary, refreshSummary]);

  const refreshRecordings = recordings.refresh;
  const refresh = useCallback(async () => {
    await Promise.all([
      dictationListed ? refreshMetadata() : undefined,
      summaryActive ? refreshSummary() : undefined,
      // Both modes: the rows in Phase 1, the extra facts with the summary.
      refreshRecordings(),
    ]);
  }, [
    dictationListed,
    refreshMetadata,
    summaryActive,
    refreshSummary,
    refreshRecordings,
  ]);

  return {
    items,
    loading: summaryActive
      ? summary.load === "loading" || (dictationListed && isLoading)
      : (dictationListed && isLoading) || recordings.loading,
    sources,
    fullVocabulary,
    refresh,
  };
}

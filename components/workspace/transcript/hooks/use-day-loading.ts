"use client";

import { useCallback, useRef, useState } from "react";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import type { TranscriptionJob } from "@/lib/recording/types";

interface UseDayLoadingOptions {
  applyJob: (job: TranscriptionJob) => void;
  setFailedDayIds: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
}

/**
 * Per-day lazy transcript load (DIAAT-457): a hearing comes without transcripts and a day's is
 * read when it is selected, as a hearing of several long days can be too big for one response.
 * Moved out of `HearingDetailView` with the same behaviour.
 *
 * The search may already hold a day it downloaded: the page gives this hook the search's
 * `takeJob` through `takeSearchedJobRef` (the search needs `loadingShown` from here, so the two
 * cannot be handed to each other as arguments). A day downloaded by both would be audited as
 * viewed twice.
 */
export function useDayLoading({
  applyJob,
  setFailedDayIds,
}: UseDayLoadingOptions) {
  const loadingDayIds = useRef(new Set<string>());
  const [loadingShown, setLoadingShown] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const takeSearchedJobRef = useRef<
    (dayId: string) => TranscriptionJob | undefined
  >(() => undefined);

  const loadTranscript = useCallback(
    async (dayId: string) => {
      if (loadingDayIds.current.has(dayId)) return;
      const searched = takeSearchedJobRef.current(dayId);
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
    [applyJob, setFailedDayIds]
  );

  return { loadingDayIds, loadingShown, loadTranscript, takeSearchedJobRef };
}

"use client";

import { useEffect, useRef, useState } from "react";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { HISTORY_PAGE_SIZE, type HistoryPage } from "@/lib/recording/history";

export interface RecordingHistoryState {
  data: HistoryPage | null;
  error: string | null;
  loading: boolean;
  /** How many pages there are, at least one. */
  pages: number;
}

/**
 * Reads one page of a hearing's audit history (DIAAT-395, `GET /api/hearings/<id>/history`) while
 * `enabled`. Shared by the old "History" section (`RecordingHistory`) and the History drawer of
 * the workspace, so both ask the API the same way and report the same words.
 *
 * `revision` goes up as the page's changes are answered: an open history is read again, to show
 * what they recorded. The page whose rows are on screen is then read in place: its rows and
 * paging buttons stay as they are, keeping the focus, and stay if that read fails.
 */
export function useRecordingHistory({
  hearingId,
  page,
  revision,
  enabled,
}: {
  hearingId: string;
  page: number;
  revision?: number;
  enabled: boolean;
}): RecordingHistoryState {
  const [data, setData] = useState<HistoryPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // The page whose rows are on screen.
  const shown = useRef<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` is not read here, it only says the rows must be read again
  useEffect(() => {
    if (!enabled) {
      shown.current = null;
      return;
    }
    const view = `${hearingId}:${page}`;
    const again = shown.current === view;
    let current = true;
    if (!again) {
      shown.current = null;
      setLoading(true);
      setError(null);
    }
    recordingFetch(
      apiPath(
        `/api/hearings/${encodeURIComponent(hearingId)}/history?page=${page}&page_size=${HISTORY_PAGE_SIZE}`
      )
    )
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(
            response.status === 404
              ? "The history is not available for this recording."
              : "The history could not be loaded. Try again."
          );
        }
        return (await response.json()) as HistoryPage;
      })
      .then((result) => {
        if (!current) return;
        shown.current = view;
        setData(result);
        setLoading(false);
      })
      .catch((err) => {
        if (!current || again) return;
        setError(
          err instanceof Error
            ? err.message
            : "The history could not be loaded."
        );
        setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [enabled, hearingId, page, revision]);

  const pages = data
    ? Math.max(1, Math.ceil(data.total / HISTORY_PAGE_SIZE))
    : 1;
  return { data, error, loading, pages };
}

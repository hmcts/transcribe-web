"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getHearingRecord,
  type HearingRecord,
  HearingRecordsError,
} from "@/lib/hearings/records-api";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import type { Hearing } from "@/lib/recording/types";

export type HearingLoad =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ready"; hearing: Hearing };

/** What reading a recording hearing came to (no state: the two hooks below hold it). */
type RecordingRead =
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ready"; hearing: Hearing };

/**
 * A recording hearing, read in the browser in the tab's jurisdiction (DIAAT-334) without
 * transcripts (DIAAT-457), as `HearingPage` does. 404 is `missing` (unknown, or another user's or
 * jurisdiction's: the API answers the same, so no data is ever shown); any other failure is
 * `failed`.
 */
async function readRecordingHearing(hearingId: string): Promise<RecordingRead> {
  try {
    const response = await recordingFetch(
      apiPath(
        `/api/hearings/${encodeURIComponent(hearingId)}?transcripts=false`
      ),
      { cache: "no-store" }
    );
    if (response.status === 404) return { kind: "missing" };
    if (!response.ok) return { kind: "failed" };
    const body = await response.json();
    return { kind: "ready", hearing: body.hearing as Hearing };
  } catch {
    return { kind: "failed" };
  }
}

/**
 * A hearing, loaded in the browser in the tab's jurisdiction (DIAAT-334) without transcripts
 * (DIAAT-457), as `HearingPage` does. 404 is `missing`; any other failure is `failed`, which
 * `retry` asks again. A recording hearing with no days is `missing` too.
 */
export function useHearingLoad(hearingId: string): {
  load: HearingLoad;
  retry: () => void;
} {
  const [load, setLoad] = useState<HearingLoad>({ kind: "loading" });
  const run = useCallback(async () => {
    setLoad({ kind: "loading" });
    const read = await readRecordingHearing(hearingId);
    setLoad(
      read.kind === "ready" && read.hearing.days.length === 0
        ? { kind: "missing" }
        : read
    );
  }, [hearingId]);
  useEffect(() => {
    void run();
  }, [run]);
  return { load, retry: () => void run() };
}

export type HearingEntityLoad =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed" }
  /** `hearing` is null when the entity holds no recording day (or none this role may read). */
  | { kind: "ready"; record: HearingRecord; hearing: Hearing | null };

/**
 * A hearing entity (DIAAT-554, D30; workspace-26), loaded in the browser: its record
 * (`GET /api/hearing-records/<id>`, which answers 404 for another user's or another jurisdiction's
 * hearing and for an unknown one alike), then its recording days when it has any. A hearing with
 * no recording is ready with `hearing: null`; the Transcript tab says so. Not the caller's: `missing`.
 */
export function useHearingEntityLoad(hearingId: string): {
  load: HearingEntityLoad;
  retry: () => void;
} {
  const [load, setLoad] = useState<HearingEntityLoad>({ kind: "loading" });
  const run = useCallback(async () => {
    setLoad({ kind: "loading" });
    let record: HearingRecord;
    try {
      record = await getHearingRecord(hearingId);
    } catch (error) {
      setLoad({
        kind:
          error instanceof HearingRecordsError && error.status === 404
            ? "missing"
            : "failed",
      });
      return;
    }
    if ((record.day_count ?? 0) === 0) {
      setLoad({ kind: "ready", record, hearing: null });
      return;
    }
    const read = await readRecordingHearing(hearingId);
    if (read.kind === "failed") {
      setLoad({ kind: "failed" });
      return;
    }
    setLoad({
      kind: "ready",
      record,
      hearing:
        read.kind === "ready" && read.hearing.days.length > 0
          ? read.hearing
          : null,
    });
  }, [hearingId]);
  useEffect(() => {
    void run();
  }, [run]);
  return { load, retry: () => void run() };
}

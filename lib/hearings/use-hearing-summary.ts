"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchHearingSummary, type SummaryItem } from "./summary-api";

// DIAAT-549b, D29: the hearing summary as the list reads it. One request loads
// everything; it is repeated every 5 seconds only while some hearing is being
// transcribed, or, a bounded number of times, while a ready transcript has no passage count yet
// (parity P-14: nothing polls for a judge with nothing in flight).
// The answer is "unavailable" when the endpoint is not there (404, 403) or the
// first read fails: the caller then uses the Phase 1 sources, so the list is
// never blank for want of this endpoint.

export const SUMMARY_POLL_INTERVAL_MS = 5000;

// A transcript that is ready has its passage count worked out after the fact (the API's repair
// budget), so `passages_to_check` can be null for a while. The summary is read again for it, but
// a bounded number of times: if the count is still not there after this many reads the page keeps
// saying "Checking passages" and stops asking (a transcription in flight is not bounded).
export const SUMMARY_PASSAGES_MAX_POLLS = 12;

export type SummaryLoad =
  /** Not asked: the flag is off, the user has no `hearing.own`, or the hook is not enabled. */
  | "off"
  | "loading"
  | "ready"
  /** Asked and not usable: use Phase 1. */
  | "unavailable";

export interface HearingSummary {
  load: SummaryLoad;
  items: SummaryItem[];
  /** A read after the first one failed: the rows of the last good read are kept. */
  error: boolean;
  /** Reads again now (a no-op unless the summary is in use). */
  refresh: () => Promise<void>;
}

function inFlight(items: readonly SummaryItem[]): boolean {
  return items.some((item) => item.recording.state === "processing");
}

/** The hearings whose transcript is ready and whose passage count is not known yet. */
function pendingPassages(items: readonly SummaryItem[]): string[] {
  return items
    .filter(
      (item) =>
        item.kind === "hearing" &&
        item.recording.state === "ready" &&
        item.recording.passages_to_check === null
    )
    .map((item) => item.id)
    .sort((a, b) => a.localeCompare(b));
}

export function useHearingSummary(enabled: boolean): HearingSummary {
  const [load, setLoad] = useState<SummaryLoad>(enabled ? "loading" : "off");
  const [items, setItems] = useState<SummaryItem[]>([]);
  const [error, setError] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const loadRef = useRef(load);
  loadRef.current = load;
  // A read that started before the hook was disabled or unmounted is ignored.
  const generation = useRef(0);
  // Reads are numbered in the order they start; an answer older than one already applied is
  // dropped, so a slow read never puts stale rows over fresher ones.
  const started = useRef(0);
  const applied = useRef(0);
  // The reads made for a missing passage count, for the same hearings (reset when they change).
  const passageReads = useRef({ ids: "", count: 0 });

  const read = useCallback(async () => {
    if (!enabled) return;
    const mine = generation.current;
    started.current += 1;
    const sequence = started.current;
    const result = await fetchHearingSummary().catch(
      () => ({ ok: false, reason: "failed" }) as const
    );
    if (mine !== generation.current || sequence < applied.current) return;
    applied.current = sequence;
    if (result.ok) {
      setItems(result.items);
      setError(false);
      setLoad("ready");
      return;
    }
    if (loadRef.current === "ready" && result.reason !== "absent") {
      // Keep what the last good read said; the page says the list may be out of date.
      setError(true);
      return;
    }
    // Not there (404, 403), or the first read failed: Phase 1.
    setItems([]);
    setError(false);
    setLoad("unavailable");
  }, [enabled]);

  useEffect(() => {
    generation.current += 1;
    applied.current = started.current;
    if (!enabled) {
      setItems([]);
      setError(false);
      setLoad("off");
      return;
    }
    setLoad("loading");
    void read();
    return () => {
      generation.current += 1;
    };
  }, [enabled, read]);

  useEffect(() => {
    if (!enabled) return;
    passageReads.current = { ids: "", count: 0 };
    const id = setInterval(() => {
      if (loadRef.current !== "ready") return;
      if (inFlight(itemsRef.current)) {
        void read();
        return;
      }
      const pending = pendingPassages(itemsRef.current).join(",");
      if (pending === "") {
        passageReads.current = { ids: "", count: 0 };
        return;
      }
      if (passageReads.current.ids !== pending) {
        passageReads.current = { ids: pending, count: 0 };
      }
      if (passageReads.current.count >= SUMMARY_PASSAGES_MAX_POLLS) return;
      passageReads.current.count += 1;
      void read();
    }, SUMMARY_POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [enabled, read]);

  const refresh = useCallback(async () => {
    if (loadRef.current === "ready") await read();
  }, [read]);

  // The first render after `enabled` turns on still holds "off" until the effect runs: say
  // "loading" from that render (and "off" the moment it is turned off), so a caller never sees a
  // settled empty list in between.
  const shownLoad: SummaryLoad = !enabled
    ? "off"
    : load === "off"
      ? "loading"
      : load;
  return { load: shownLoad, items: enabled ? items : [], error, refresh };
}

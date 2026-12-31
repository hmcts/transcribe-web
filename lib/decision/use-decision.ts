"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDecision, previewDecision } from "./api";
import { DecisionError, fallbackMessage, isNotAvailable } from "./errors";
import { nextStep } from "@/lib/step";
import type { DecisionDocument, DecisionSource } from "./types";

// DIAAT-539, DIAAT-562: the one way a page loads a decision.
//
// - `{kind: "hearing", hearingId}` reads `GET /api/decisions/{h}` (the stored decision, or the one
//   the hearing's own answers make).
// - `{kind: "draft", inputs}` posts the preview (nothing stored): **debounced 600 ms, one request in
//   flight, the latest wins, a stale answer is ignored**, as the template preview does
//   (`components/admin/templates/preview-step.tsx`). A change made while a request is out is asked for
//   as soon as it answers, from what the page holds then.
// - `null`: not asked (the tab's flag is off, or there is nothing to build from yet).
//
// A failed read leaves the document the page already holds where it is (AC-X15): `error` is set and
// the last good `document` stays. A 404 `decision_tab_off` is not a failure: `phase` is "unavailable"
// and a page shows a quiet "not available" state, not an error banner.
// The tab becoming visible again reads again, so a decision changed in another window is not shown stale.

/** How long typing must stop before a draft's preview is asked for. */
export const PREVIEW_DEBOUNCE_MS = 600;

/** `idle`: no source was given, so nothing is asked. */
export type DecisionPhase =
  | "idle"
  | "loading"
  | "ready"
  | "error"
  | "unavailable";

export interface DecisionLoad {
  /** The last good document; kept when a later read fails. */
  document: DecisionDocument | null;
  phase: DecisionPhase;
  /** The last read's failure while `phase` is "error"; null otherwise. */
  error: DecisionError | null;
  /**
   * Reads again now (a pending debounce is cut short). Resolves when a read that started after this
   * call has finished: when one is already out, that is the follow-up it queues, not the one out.
   * Resolves true when that read answered (the document the page holds is then current), false when it
   * failed or the decision is not available.
   */
  refresh: () => Promise<boolean>;
  /**
   * As `refresh`, unless the page took the answer of a read that started after `step` (`lib/step`),
   * or one such is out: then that read is the one waited for, and no other is asked for. One a write's
   * document dropped (`apply`) does not count: another read follows it.
   */
  refreshAfter: (step: number) => Promise<boolean>;
  /**
   * Take a document a write answered with, as the current one. A read already out is dropped, so its
   * older answer cannot put an older decision over this one.
   */
  apply: (document: DecisionDocument) => void;
  /**
   * The document the page holds right now, including one `apply` took a moment ago that has not been
   * drawn yet. Read it after an `await` (a save that has just answered), where the `document` a render
   * closed over is older.
   */
  latest: () => DecisionDocument | null;
}

function asDecisionError(error: unknown): DecisionError {
  if (error instanceof DecisionError) return error;
  return new DecisionError({
    status: 0,
    code: "unknown",
    message: fallbackMessage(0),
  });
}

/** How many reads `refreshAfter` waits for before it gives up on writes that keep dropping them. */
const REFRESH_AFTER_TRIES = 3;

export function useDecision(source: DecisionSource | null): DecisionLoad {
  const inputs = source?.kind === "draft" ? source.inputs : null;
  const hearingId = source?.kind === "hearing" ? source.hearingId : null;
  // The same hearing and the same inputs are one source, whatever object they arrive in. `identity`
  // is what the document belongs to: a change of it starts over; a change of a draft's inputs does not.
  const identity = inputs ? "draft" : hearingId ? `hearing:${hearingId}` : null;
  const key = useMemo(
    () => (inputs ? `d:${JSON.stringify(inputs)}` : identity),
    [inputs, identity]
  );

  const [document, setDocument] = useState<DecisionDocument | null>(null);
  const [phase, setPhase] = useState<DecisionPhase>(key ? "loading" : "idle");
  const [error, setError] = useState<DecisionError | null>(null);

  const sourceRef = useRef(source);
  sourceRef.current = source;
  const keyRef = useRef(key);
  keyRef.current = key;
  const documentRef = useRef(document);
  documentRef.current = document;
  const alive = useRef(true);
  // Bumped when the page takes another document (`apply`), changes hearing, or unmounts: an answer
  // that was asked for before is dropped.
  const generation = useRef(0);
  // The reading in progress (every pass of it, the follow-up included), settled when it is over.
  const flight = useRef<Promise<boolean> | null>(null);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The step (`lib/step`) at which the last read started; the step of the last read whose answer the
  // page took (its document, or its failure), and whether it answered. A write's document (`apply`)
  // drops a read still out and is not known to follow any step, so it puts `takenStep` back to 0.
  const startedStep = useRef(0);
  const takenStep = useRef(0);
  const takenAnswered = useRef(false);
  // Whoever waits for the next read to finish (`refreshAfter`): told that read's step, or 0 when the
  // reading ends (or the page goes) with no read to report.
  const readWaiters = useRef(new Set<(step: number) => void>());
  const readDone = useCallback((step: number) => {
    const waiting = [...readWaiters.current];
    readWaiters.current.clear();
    for (const wake of waiting) wake(step);
  }, []);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const run = useCallback((): Promise<boolean> => {
    if (flight.current) {
      // A change was made while a read is out: it is read again once that one answers, and whoever
      // asked waits for that pass too.
      again.current = true;
      return flight.current;
    }
    const pass = async (): Promise<boolean> => {
      let answered = false;
      do {
        again.current = false;
        answered = false;
        const source = sourceRef.current;
        if (!source || !alive.current) break;
        const askedKey = keyRef.current;
        const askedGeneration = generation.current;
        const askedStep = nextStep();
        startedStep.current = askedStep;
        if (!documentRef.current) setPhase("loading");
        const current = () =>
          alive.current &&
          askedGeneration === generation.current &&
          askedKey === keyRef.current;
        try {
          const answer =
            source.kind === "hearing"
              ? await getDecision(source.hearingId)
              : await previewDecision(source.inputs);
          answered = true;
          if (current()) {
            takenStep.current = askedStep;
            takenAnswered.current = true;
            // `latest()` answers with this at once, as it does for `apply` (the Add dialog counts
            // what is left from it as soon as its read has finished, before the page is drawn).
            documentRef.current = answer;
            setDocument(answer);
            setError(null);
            setPhase("ready");
          }
        } catch (caught) {
          if (current()) {
            takenStep.current = askedStep;
            takenAnswered.current = false;
            const failure = asDecisionError(caught);
            if (isNotAvailable(failure)) {
              setError(null);
              setPhase("unavailable");
            } else {
              setError(failure);
              setPhase("error");
            }
          }
        }
        readDone(askedStep);
      } while (again.current && alive.current);
      return answered;
    };
    const reading = pass().finally(() => {
      flight.current = null;
      readDone(0);
    });
    flight.current = reading;
    return reading;
  }, [readDone]);

  // A new hearing (or going from a draft to a hearing) starts over: nothing of the last one stays.
  useEffect(() => {
    generation.current += 1;
    takenStep.current = 0;
    setDocument(null);
    documentRef.current = null;
    setError(null);
    setPhase(identity ? "loading" : "idle");
  }, [identity]);

  // Ask for the document. The first one for a source is asked for at once; a draft's later changes wait
  // until the typing has stopped.
  useEffect(() => {
    clearTimer();
    if (!key) return;
    const wait =
      key.startsWith("d:") && documentRef.current ? PREVIEW_DEBOUNCE_MS : 0;
    timer.current = setTimeout(() => {
      timer.current = null;
      void run();
    }, wait);
    return clearTimer;
  }, [key, run, clearTimer]);

  // Read again when the tab comes back.
  useEffect(() => {
    if (!key) return;
    const onVisible = () => {
      if (globalThis.document.visibilityState !== "visible") return;
      clearTimer();
      void run();
    };
    globalThis.document.addEventListener("visibilitychange", onVisible);
    return () =>
      globalThis.document.removeEventListener("visibilitychange", onVisible);
  }, [key, run, clearTimer]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      readDone(0);
      generation.current += 1;
      clearTimer();
    };
  }, [clearTimer, readDone]);

  const refresh = useCallback(() => {
    clearTimer();
    return run();
  }, [run, clearTimer]);

  const refreshAfter = useCallback(
    async (step: number): Promise<boolean> => {
      const askedKey = keyRef.current;
      const same = () =>
        alive.current && !!sourceRef.current && keyRef.current === askedKey;
      // Only a read of this source, whose answer the page took, has the change.
      const covered = () => same() && takenStep.current > step;
      // Each read that started after the step and finished is one try: one a write's document dropped
      // (`apply`) does not have the change, and another is asked for. It gives up (false: not shown)
      // when the source changes, the page goes, or writes keep dropping the reads.
      let tries = 0;
      while (tries < REFRESH_AFTER_TRIES) {
        if (covered()) return takenAnswered.current;
        if (!same()) return false;
        const next = new Promise<number>((wake) => {
          readWaiters.current.add(wake);
        });
        // A read out that started after the step has it, if the page takes its answer.
        if (!(flight.current && startedStep.current > step)) void refresh();
        if ((await next) > step) tries += 1;
      }
      return covered() && takenAnswered.current;
    },
    [refresh]
  );

  const apply = useCallback((next: DecisionDocument) => {
    // Answers can arrive out of order (a quote from Ask while the Decision tab saves, DIAAT-545): a
    // document older than the one held is not taken. The token only goes up while the decision exists.
    const held = documentRef.current;
    if (
      held &&
      typeof held.version === "number" &&
      typeof next.version === "number" &&
      next.version < held.version
    ) {
      return;
    }
    generation.current += 1;
    takenStep.current = 0;
    documentRef.current = next;
    setDocument(next);
    setError(null);
    setPhase("ready");
  }, []);

  const latest = useCallback(() => documentRef.current, []);

  return { document, phase, error, refresh, refreshAfter, apply, latest };
}

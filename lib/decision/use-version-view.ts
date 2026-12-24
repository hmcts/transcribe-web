"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getVersion } from "./api";
import { DecisionError, fallbackMessage } from "./errors";
import type { DecisionDocument } from "./types";

// DIAAT-543 (View): the document of one older version, read only, for `?version=n`.
//
// - `number: null` asks for nothing (the current draft is on the page).
// - A new number, or a new hearing, drops the last document at once: a version is never shown under
//   another one's banner.
// - One read at a time per number; an answer to a number that is no longer asked for is ignored.
// - Nothing is stored and nothing is logged: a version is read, never written (D40: view is not audited).

export type VersionViewPhase = "idle" | "loading" | "ready" | "error";

export interface VersionView {
  document: DecisionDocument | null;
  phase: VersionViewPhase;
  error: DecisionError | null;
  /** Read it again (Try again). */
  retry: () => void;
}

export function useVersionView(
  hearingId: string,
  number: number | null
): VersionView {
  const [state, setState] = useState<{
    key: string | null;
    document: DecisionDocument | null;
    phase: VersionViewPhase;
    error: DecisionError | null;
  }>({ key: null, document: null, phase: "idle", error: null });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  const key = number === null ? null : `${hearingId}:${number}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how Try again asks for a second read
  useEffect(() => {
    const asked = ++latest.current;
    if (number === null || key === null) {
      setState({ key: null, document: null, phase: "idle", error: null });
      return;
    }
    setState({ key, document: null, phase: "loading", error: null });
    getVersion(hearingId, number).then(
      (document) => {
        if (asked === latest.current) {
          setState({ key, document, phase: "ready", error: null });
        }
      },
      (caught) => {
        if (asked !== latest.current) return;
        const error =
          caught instanceof DecisionError
            ? caught
            : new DecisionError({
                status: 0,
                code: "unknown",
                message: fallbackMessage(0),
              });
        setState({ key, document: null, phase: "error", error });
      }
    );
    return () => {
      latest.current += 1;
    };
  }, [hearingId, number, key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // For the render in which the number has changed but the effect has not run yet: nothing of the
  // old number is shown.
  if (state.key !== key) {
    return {
      document: null,
      phase: key === null ? "idle" : "loading",
      error: null,
      retry,
    };
  }
  return { ...state, retry };
}

/** `?version=` as a number: a whole number from 1; anything else is no version. */
export function parseVersionParam(
  value: string | null | undefined
): number | null {
  if (value === null || value === undefined || !/^[1-9]\d{0,8}$/.test(value)) {
    return null;
  }
  return Number(value);
}

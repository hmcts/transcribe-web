"use client";

import { useCallback, useState } from "react";

export type CopyReferenceState = "idle" | "copied" | "refused";

/**
 * Copies an error reference to the clipboard. `refused` is the answer when the browser has no
 * clipboard here or will not use it (an insecure page, a denied permission): the caller says
 * so, so a person who pressed Copy reference is never left guessing. Used by
 * `SomethingWentWrong` and by `app/global-error.tsx`.
 */
export function useCopyReference(
  reference: string | undefined,
  onCopied?: () => void
): { state: CopyReferenceState; copy: () => Promise<void> } {
  // What was said is about one reference: a different error is a different reference, and
  // starts again from idle.
  const [result, setResult] = useState<{
    reference?: string;
    state: CopyReferenceState;
  }>({ state: "idle" });
  const state = result.reference === reference ? result.state : "idle";

  const copy = useCallback(async () => {
    if (!reference) return;
    try {
      await navigator.clipboard.writeText(reference);
    } catch {
      setResult({ reference, state: "refused" });
      return;
    }
    setResult({ reference, state: "copied" });
    onCopied?.();
  }, [reference, onCopied]);

  return { state, copy };
}

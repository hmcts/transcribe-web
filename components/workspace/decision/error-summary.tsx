"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { errorLinks } from "@/lib/decision/checklist";
import type { Gap } from "@/lib/decision/types";

// DIAAT-542, AC-X7 (P:2873, CSS P:567-570, 720-721): "There's a problem", shown after the judge pressed
// Mark as ready with gaps (`decision-14` decides when and passes `gaps`). It takes focus when it appears
// and again when `focusKey` changes (a second press that still has gaps). Each link goes to the
// question in Details (which puts focus on it) or to the section in Notes. The kit's `ErrorSummary` is
// not used: its links stay on the page (`#id`), these leave it for another tab.
//
// It is scrolled below the sticky header: `scroll-margin-top` in `app/globals.css` reads `--chrome-top`
// and `--pinned-top` (AC-X3).

export function DecisionErrorSummary({
  gaps,
  hearingId,
  focusKey,
}: {
  gaps: readonly Gap[];
  hearingId: string;
  /** Focus the summary again when this changes. */
  focusKey?: unknown;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const shown = gaps.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: focusKey is the trigger
  useEffect(() => {
    if (shown) ref.current?.focus();
  }, [shown, focusKey]);
  if (!shown) return null;
  return (
    <div
      ref={ref}
      id="err-sum"
      role="alert"
      tabIndex={-1}
      data-slot="decision-error-summary"
      className="decision-error-summary"
    >
      <h3>There's a problem</h3>
      <p>Finish these before marking the decision as ready:</p>
      <ul>
        {errorLinks(gaps, hearingId).map((link) => (
          <li key={link.key}>
            <Link href={link.href}>{link.text}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

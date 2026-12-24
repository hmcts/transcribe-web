"use client";

import { ErrorSummary } from "@/components/ui/error-summary";
import type { DetailsProblem } from "@/lib/workspace/details";

/**
 * The Details tab's error summary (S-4.1, AC-X7): "There's a problem" and a link to each
 * question with something to put right ("Enter case number"), each moving focus to its field.
 * The kit's summary does the rest: `role="alert"`, it takes focus when it appears and again on
 * every failed Submit (`attempt`), and it shows nothing without a problem. It is drawn only
 * while Details is the tab on show: a Submit from Notes sends the judge here, and the summary
 * takes focus once the tab is.
 */
export function DetailsErrorSummary({
  problems,
  active,
  attempt,
}: {
  problems: readonly DetailsProblem[];
  /** Details is the tab on show. */
  active: boolean;
  /** Counts the Submits that stopped on missing answers. */
  attempt: number;
}) {
  return (
    <ErrorSummary
      errors={
        active
          ? problems.map((problem) => ({
              id: problem.id,
              message: problem.text,
            }))
          : []
      }
      focusKey={attempt}
    />
  );
}

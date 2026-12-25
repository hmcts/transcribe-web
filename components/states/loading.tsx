"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { usePageTitle } from "@/hooks/use-page-title";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";

/**
 * Loading (DIAAT-565a, P:4763): skeleton lines and one polite status line, with no heading.
 * Shown by `AccessProvider` while it asks who the user is, by `AccessGate` while it checks
 * and by `JurisdictionProvider` while it loads. A list page that loads its own rows says what
 * it is loading itself ("Loading your hearings…") through `label`.
 *
 * The lines are decoration (the kit's `Skeleton` is `aria-hidden`); the status text is what is
 * announced. The lines carry `aria-busy` while it lasts; the status is not inside them, because
 * `aria-busy` on a live region (or on an ancestor of one) holds its announcements back. The
 * status is on the page empty and given its words after mount, so it is announced (WCAG 4.1.3).
 */
export function LoadingState({
  label = "Loading BenchNotes…",
  lines = 3,
}: {
  label?: string;
  /** How many skeleton lines to draw. */
  lines?: number;
}) {
  usePageTitle("Loading");
  const said = useStatusAfterMount(label);
  return (
    <div
      data-slot="loading-state"
      className="mx-auto flex min-h-[50vh] w-full max-w-xl flex-col justify-center gap-3 py-10"
    >
      <div
        className="flex flex-col gap-2.5"
        aria-hidden="true"
        aria-busy="true"
      >
        {Array.from({ length: lines }, (_, index) => (
          <Skeleton
            key={index}
            className={
              index === 1
                ? "w-[70%]"
                : index === lines - 1
                  ? "w-1/2"
                  : undefined
            }
          />
        ))}
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {said}
      </p>
    </div>
  );
}

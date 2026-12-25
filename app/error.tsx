"use client";

import { SomethingWentWrong } from "@/components/states";
import { usePageTitle } from "@/hooks/use-page-title";
import { useRenderErrorReport } from "@/hooks/use-render-error-report";
import { errorReference } from "@/lib/error-reference";

/**
 * The error boundary of every page (shell-27, S-0.5): an unexpected error while a page renders
 * shows "Something went wrong" with a reference, inside the root layout, so the header, footer
 * and skip link are still there. Before this file there was none, and every render error went
 * to `global-error.tsx` and blanked the whole page. `global-error.tsx` still answers for an
 * error in the root layout itself.
 *
 * Always on, not behind `redesign_shell`: it replaces nothing that has a flag, it fills a gap,
 * and the state draws properly with the flag off (the kit's plain tokens; the redesign ones
 * only refine it). Next 16.4 gives the boundary `retry` (re-fetch and re-render); `reset`
 * (re-render only) is the fallback if it is absent.
 */
export default function RouteError({
  error,
  retry,
  reset,
}: {
  error: Error & { digest?: string };
  retry?: () => void;
  reset?: () => void;
}) {
  usePageTitle("Something went wrong");
  useRenderErrorReport(error);
  const tryAgain = retry ?? reset;
  return (
    <SomethingWentWrong
      reference={errorReference(error)}
      onRetry={tryAgain ? () => tryAgain() : undefined}
    />
  );
}

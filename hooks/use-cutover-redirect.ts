"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { focusMainWhenArrived } from "@/hooks/use-legacy-redirect";
import { carryQuery } from "@/lib/routes/redirects";
import { useFlagsRead, useHearingWorkspace } from "@/providers/runtime-flags";

// DIAAT-556, SD-23, D18: the redirect from an old page of the hearing area (`/recording/jobs/<id>`,
// `/record`) to the workspace. It is not `useLegacyRedirect`, whose rules are the other areas':
// that one follows the flag for as long as the page is open. This one:
//  - waits for the first read of the flags (`flagsRead`), and uses the value that read gave;
//  - decides once per page load. A flag that changes while the page is open moves nothing: the
//    runtime flags are read again whenever the browser tab becomes visible, and a redirect on a
//    flip would end a recording that is under way;
//  - never redirects a page that holds work (a recording, typed words or answers, a draft offered
//    for restore), because the navigation would unmount it. That page stays for the load.
// Turning the flag off is the rollback: the next load of the old page stays on it, and the
// workspace sends its visitors back (components/workspace/hearing-workspace.tsx).

export type CutoverPhase = "undecided" | "redirecting" | "staying";

interface CutoverOptions {
  /** The workspace address. The query of the old address is carried onto it. */
  to: string;
  /** The page holds something a navigation would lose. Read until the page has been decided. */
  holdsWork?: boolean;
  /**
   * The page has finished finding out whether it holds work (the live draft has been looked for).
   * Until then, with no work yet, the decision waits. Default true.
   */
  settled?: boolean;
  /** Query parameters of the old address that keep the visitor on the old page. */
  staysFor?: (search: URLSearchParams) => boolean;
}

export function useCutoverRedirect({
  to,
  holdsWork = false,
  settled = true,
  staysFor,
}: CutoverOptions): { phase: CutoverPhase; redirecting: boolean } {
  const router = useRouter();
  const read = useFlagsRead();
  const live = useHearingWorkspace();
  // The flag as the first read said it. Never updated afterwards.
  const [fixed, setFixed] = useState<boolean | null>(null);
  if (fixed === null && read) setFixed(live);

  const [phase, setPhase] = useState<CutoverPhase>("undecided");
  // The decision is made once, even when React runs the effect twice (strict mode).
  const decided = useRef(false);

  useEffect(() => {
    if (decided.current || fixed === null) return;
    const decide = (next: CutoverPhase) => {
      decided.current = true;
      setPhase(next);
    };
    if (!fixed) return decide("staying");
    if (staysFor?.(new URLSearchParams(window.location.search))) {
      return decide("staying");
    }
    if (holdsWork) return decide("staying");
    if (!settled) return;
    decide("redirecting");
    const destination = `${carryQuery(to, window.location.search)}${window.location.hash}`;
    router.replace(destination);
    focusMainWhenArrived(destination);
  }, [fixed, holdsWork, settled, staysFor, to, router]);

  // From the render that has what the effect decides by, not one commit later: the old page must
  // not be drawn (and must not start loading) for the moment before the redirect is sent.
  const goesNow =
    fixed === true &&
    !holdsWork &&
    settled &&
    !(
      typeof window !== "undefined" &&
      staysFor?.(new URLSearchParams(window.location.search))
    );
  const redirecting =
    phase === "redirecting" || (phase === "undecided" && goesNow);

  return { phase, redirecting };
}

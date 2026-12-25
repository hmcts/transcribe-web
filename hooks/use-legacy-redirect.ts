"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { resolveNamedFlag } from "@/lib/flags/runtime-flags";
import { carryQuery } from "@/lib/routes/redirects";
import { useRuntimeFlags } from "@/providers/runtime-flags";

// DIAAT-553, D18: the one client redirect for a legacy page (the registry is
// lib/routes/redirects.ts). A flag is read in the browser, so the redirect is
// too, and "turn the flag off" is the rollback: no deploy, no cached redirect.

/** How long to wait for the destination to appear before giving up on moving focus. */
const FOCUS_WAIT_MS = 3000;

/**
 * Move focus to the new page's main content, as a page load would. A client
 * navigation leaves it on whatever was last focused, which is gone. It runs
 * outside React because the page that asked unmounts as it leaves: it waits
 * until the address is the destination's, and only moves focus if nothing
 * else has taken it.
 */
export function focusMainWhenArrived(path: string): void {
  if (typeof window === "undefined") return;
  const wanted = path.split(/[?#]/)[0];
  const started = Date.now();
  const tick = () => {
    if (window.location.pathname === wanted) {
      const main =
        document.getElementById("main-content") ??
        document.querySelector<HTMLElement>("main");
      const active = document.activeElement;
      if (main && (!active || active === document.body)) {
        if (!main.hasAttribute("tabindex")) {
          main.setAttribute("tabindex", "-1");
          main.addEventListener(
            "blur",
            () => main.removeAttribute("tabindex"),
            {
              once: true,
            }
          );
        }
        main.focus({ preventScroll: true });
      }
      return;
    }
    if (Date.now() - started < FOCUS_WAIT_MS) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Redirect the page that calls it to `to`, once `when` is on.
 *
 *  - `when: null` redirects at once; a name waits until the runtime flags have
 *    been read (until then the old page renders, as it does today), then uses
 *    the flag (the API's value, else the deploy default).
 *  - The query and hash of the old address are kept (a parameter `to` names
 *    itself wins). `router.replace`, so Back does not return to the old address.
 *  - `redirecting` is true from then on: render nothing. If the flag is turned
 *    off while the page is open it goes back to false and the page shows again.
 *  - `oncePerLoad`, for a page that can hold work (a chosen file, an upload under way): the first
 *    read of the flags decides, and a flag turned on later moves nothing until the page is next
 *    opened. A failed first read leaves the old page for the load.
 */
export function useLegacyRedirect({
  to,
  when,
  oncePerLoad = false,
}: {
  to: string;
  when: string | null;
  oncePerLoad?: boolean;
}): { redirecting: boolean } {
  const router = useRouter();
  const flags = useRuntimeFlags();
  const flagsRead = flags.redesignManageLoaded;
  const live = when === null || (flagsRead && resolveNamedFlag(flags, when));
  const [first, setFirst] = useState<boolean | null>(null);
  if (oncePerLoad && first === null && flags.redesignManageSettled) {
    setFirst(live);
  }
  const redirecting = oncePerLoad ? (first ?? when === null) : live;

  // The destination this page has already been sent to, so a re-render (or React's
  // strict-mode double effect) does not send it twice.
  const sentTo = useRef<string | null>(null);
  useEffect(() => {
    if (!redirecting) {
      sentTo.current = null;
      return;
    }
    const destination = `${carryQuery(to, window.location.search)}${window.location.hash}`;
    if (sentTo.current === destination) return;
    sentTo.current = destination;
    router.replace(destination);
    focusMainWhenArrived(destination);
  }, [redirecting, to, router]);

  return { redirecting };
}

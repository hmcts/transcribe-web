"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { OPEN_MODAL } from "@/hooks/use-global-shortcut";

const MAIN = "#main-content";
/** How long a page that is still loading may take to show its heading. */
const HEADING_WAIT_MS = 2000;

function pageHeading(main: Element): HTMLElement | null {
  for (const heading of main.querySelectorAll<HTMLElement>("h1")) {
    if (!heading.closest('[hidden], [aria-hidden="true"], [role="dialog"]')) {
      return heading;
    }
  }
  return null;
}

function focusQuietly(element: HTMLElement) {
  if (!element.hasAttribute("tabindex")) element.setAttribute("tabindex", "-1");
  element.focus({ preventScroll: true });
}

/**
 * Moves focus to the new page's `h1` when the path changes (550: "given I move to a new page,
 * then focus lands on its h1"; WCAG 2.4.3 and 3.2.3), else to `#main-content`, so a keyboard or
 * screen reader user starts at the top of what they asked for instead of wherever the old link
 * was. Mounted once in `app/layout.tsx`; renders nothing.
 *
 * Not done: on first load; when focus is inside an element marked `data-keep-focus`; when only the query changes (`useBrowserNavigation` and
 * `providers/transcripts.tsx` push query-only URLs); while a dialog is open; when the URL
 * has a hash (the person asked for a place on the page).
 *
 * A page that shows a loading state first has no `h1` yet: focus goes to the main for now and
 * moves to the heading when it appears, but only if focus is still on the main, so it never
 * takes focus from something the person has moved to.
 */
export function RouteFocus(): null {
  const pathname = usePathname();
  const previous = useRef<string | null>(null);

  useEffect(() => {
    const before = previous.current;
    previous.current = pathname;
    if (before === null || before === pathname) return;
    if (window.location.hash) return;
    if (document.querySelector(OPEN_MODAL)) return;
    // Focus is on a control that asked to keep it across the change (the hearing workspace's
    // tab links, DIAAT-556: the page is the same, only its part changed).
    if (document.activeElement?.closest("[data-keep-focus]")) return;

    const main = document.querySelector<HTMLElement>(MAIN);
    if (!main) return;
    const heading = pageHeading(main);
    if (heading) {
      focusQuietly(heading);
      return;
    }
    focusQuietly(main);

    const observer = new MutationObserver(() => {
      const late = pageHeading(main);
      if (!late) return;
      observer.disconnect();
      if (document.activeElement === main) focusQuietly(late);
    });
    observer.observe(main, { childList: true, subtree: true });
    const stop = window.setTimeout(
      () => observer.disconnect(),
      HEADING_WAIT_MS
    );
    return () => {
      window.clearTimeout(stop);
      observer.disconnect();
    };
  }, [pathname]);

  return null;
}

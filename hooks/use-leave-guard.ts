"use client";

import { useEffect, useRef } from "react";

/**
 * Ask before leaving the page while ``active`` (work nothing would restore, such as a
 * template's answers or unsaved template fields, DIAAT-344):
 *
 * - a link in the app (Home, Help, Admin...): caught before Next's <Link> handles it;
 * - Back and Forward: a guard history entry, as providers/transcripts.tsx does for a
 *   live recording, so the first Back stays on the page and asks;
 * - with ``beforeUnload``, closing or reloading the tab (the browser's own prompt).
 *
 * With ``history: false`` Back and Forward are not guarded, so no entry is added: for
 * a guard that is only briefly needed, whose entry would outlive it (DIAAT-414).
 *
 * Switching jurisdiction is guarded separately (useJurisdictionSwitchGuard).
 *
 * With ``ask``, a link in the app is not put to ``window.confirm``: the click is stopped
 * (``preventDefault``) and ``ask(href)`` is called with where it was going (path, query and
 * hash), so the caller can show its own named dialog and navigate on "leave" (the dictation
 * dock's "You're still recording", DIAAT-547). ``allow`` names links that never ask (a
 * link inside the same hearing). Back, Forward and closing the tab are unchanged: their prompts
 * are the browser's and cannot wait for a dialog.
 */
export function useLeaveGuard(
  active: boolean,
  message: string,
  {
    beforeUnload = false,
    history = true,
    ask,
    allow,
  }: {
    beforeUnload?: boolean;
    history?: boolean;
    ask?: (href: string) => void;
    allow?: (to: URL) => boolean;
  } = {}
): void {
  const historyGuard = useRef(false);
  // The latest, so a new function each render does not take the listener off and put it back.
  const askRef = useRef(ask);
  const allowRef = useRef(allow);
  useEffect(() => {
    askRef.current = ask;
    allowRef.current = allow;
  });

  useEffect(() => {
    if (!active) return;
    if (history && !historyGuard.current) {
      window.history.pushState(null, "", window.location.href);
      historyGuard.current = true;
    }
    const onLinkClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (!(link instanceof HTMLAnchorElement)) return;
      if (
        (link.target && link.target !== "_self") ||
        link.hasAttribute("download")
      )
        return;
      const to = new URL(link.href, window.location.href);
      // Another site loads a new page: beforeunload asks, where it is used.
      if (to.origin !== window.location.origin) return;
      if (
        to.pathname === window.location.pathname &&
        to.search === window.location.search
      )
        return; // this page (e.g. the skip link)
      if (allowRef.current?.(to)) return;
      const asking = askRef.current;
      if (asking) {
        event.preventDefault();
        event.stopPropagation();
        asking(`${to.pathname}${to.search}${to.hash}`);
        return;
      }
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onPopState = () => {
      if (window.confirm(message)) {
        historyGuard.current = false;
        window.removeEventListener("popstate", onPopState);
        window.history.back(); // past the guard entry
      } else {
        window.history.pushState(null, "", window.location.href);
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    document.addEventListener("click", onLinkClick, true);
    if (history) window.addEventListener("popstate", onPopState);
    if (beforeUnload) window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("click", onLinkClick, true);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [active, message, beforeUnload, history]);
}

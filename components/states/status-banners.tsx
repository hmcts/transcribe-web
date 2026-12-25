"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import {
  ContextChangedBanner,
  ContextChangedNotice,
} from "@/components/access/context-changed-banner";
import {
  OFFLINE_ANNOUNCEMENT,
  OfflineBanner,
} from "@/components/states/offline-banner";
import { SessionEndedBanner } from "@/components/states/session-ended-banner";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { setSessionEndHandled } from "@/lib/access/session-state";
import { announce } from "@/lib/announce";
import { useAccess } from "@/providers/access";
import { useRedesignFlag } from "@/providers/runtime-flags";

/** The page property the stack's height is published as, so a focused control is not behind it. */
export const BANNER_BOTTOM_VAR = "--banner-bottom-h";

/**
 * The one stack of app-wide status banners (DIAAT-565a): changed in another tab, signed out
 * while working, offline. Mounted once in `app/layout.tsx` inside `RuntimeFlagsProvider`.
 *
 * Fixed to the bottom, above the dictation dock (`bottom: var(--dock-h)`) and its toasts' z
 * layer. Its measured height is published as `--banner-bottom-h` on <html>, which the layout's
 * `scroll-padding-bottom` and the toast container add, so a focused control is never covered
 * and a toast does not sit on a banner.
 *
 * With `redesign_shell` off it is today's behaviour: only the old bar for the other-tab case,
 * and a 401 sends the browser to sign in (`lib/access/session-state.ts`). The signed-out and
 * offline banners exist only under the flag.
 */
export function StatusBanners() {
  const redesign = useRedesignFlag("redesign_shell");
  const { stale, sessionEnded } = useAccess();
  const online = useOnlineStatus();

  // A 401 may leave the page where it is only while the banner that says so can show. A layout
  // effect, so the answer is in place when the page first paints: a passive effect can run after
  // the first screen is on show, and a 401 in that gap would find nothing handling it (the
  // signed-out tests failed one run in several for exactly this).
  useLayoutEffect(() => {
    setSessionEndHandled(redesign);
    return () => setSessionEndHandled(false);
  }, [redesign]);

  // Said when the connection goes and when it returns ("back online" never on first render).
  // The banner appears already filled, which a screen reader often does not read out.
  // TODO(design review): the offline wording is shared with the banner (OfflineBanner).
  const wasOffline = useRef(false);
  useEffect(() => {
    if (!redesign) return;
    if (!online) {
      wasOffline.current = true;
      announce(OFFLINE_ANNOUNCEMENT);
    } else if (wasOffline.current) {
      wasOffline.current = false;
      announce("You’re back online.");
    }
  }, [online, redesign]);

  const showOffline = redesign && !online;
  const showSessionEnded = redesign && sessionEnded;
  const showStale = redesign && stale;
  const visible = showOffline || showSessionEnded || showStale;

  const stack = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `visible` is when the stack element appears or goes
  useEffect(() => {
    const element = stack.current;
    const root = document.documentElement;
    if (!element) return;
    const publish = () =>
      root.style.setProperty(
        BANNER_BOTTOM_VAR,
        `${Math.ceil(element.getBoundingClientRect().height)}px`
      );
    publish();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(publish);
      observer.observe(element);
    }
    return () => {
      observer?.disconnect();
      root.style.removeProperty(BANNER_BOTTOM_VAR);
    };
  }, [visible]);

  if (!redesign) return stale ? <ContextChangedBanner /> : null;
  if (!visible) return null;

  return (
    <div
      ref={stack}
      data-slot="status-banners"
      className="fixed inset-x-0 z-[110] flex flex-col gap-2 px-3 pb-3 pt-1 min-[761px]:mx-auto min-[761px]:max-w-[1280px] min-[761px]:px-7 [&>*]:border [&>*]:border-current [&>*]:shadow-lg"
      style={{ bottom: "var(--dock-h, 0px)" }}
    >
      {showStale && <ContextChangedNotice />}
      {showSessionEnded && <SessionEndedBanner />}
      {showOffline && <OfflineBanner />}
    </div>
  );
}

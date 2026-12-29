"use client";

import { type RefObject, useEffect } from "react";

/**
 * Publishes the room a fixed bar at the bottom of the screen (the dictation dock) takes, from the
 * screen's edge to the bar's top (its height, and the gap under a floating bar), as
 * `--dock-h` on `<html>`, so the toasts sit above it (`components/ui/toast-host.tsx` reads
 * `var(--dock-h, 0px)`). Measured again whenever the bar's size changes, and removed on
 * unmount. The workspace dock must call this with a ref to its outer element: the /record page
 * does, on its footer (the record/stop control and Copy/Submit), so the toasts (with the shell on
 * or off) and the status banners stack above it instead of over it. `enabled` false publishes
 * nothing; the /record page does not use it to gate on `redesign_shell`, because the toasts sit
 * at the bottom whatever the flag.
 */
export const DOCK_HEIGHT_VAR = "--dock-h";

export function useDockHeight(
  ref: RefObject<HTMLElement | null>,
  enabled = true
): void {
  useEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element) return;
    const root = document.documentElement;
    const publish = () => {
      // The gap in pixels as the browser works it out, a phone's safe area included.
      const gap = Number.parseFloat(getComputedStyle(element).bottom) || 0;
      const room = Math.ceil(element.getBoundingClientRect().height + gap);
      root.style.setProperty(DOCK_HEIGHT_VAR, `${room}px`);
    };
    publish();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(publish);
      observer.observe(element);
    }
    return () => {
      observer?.disconnect();
      root.style.removeProperty(DOCK_HEIGHT_VAR);
    };
  }, [ref, enabled]);
}

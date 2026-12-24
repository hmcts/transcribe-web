import { useSyncExternalStore } from "react";

/** The prototype's breakpoint (P:4900): at 1100 px and below there is no room for a second column. */
export const ASK_NARROW_QUERY = "(max-width: 1100px)";

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function")
    return () => undefined;
  const media = window.matchMedia(ASK_NARROW_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function")
    return false;
  return window.matchMedia(ASK_NARROW_QUERY).matches;
}

/**
 * True at 1100 px and below (also when the page is zoomed in far enough to reach it). Crossing the
 * breakpoint re-renders (P:5106-5107). Wide on the server and where `matchMedia` does not exist.
 */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

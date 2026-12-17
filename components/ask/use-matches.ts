import { useSyncExternalStore } from "react";

/** Whether the media query matches now, and again whenever that changes; false on the server. */
export function useMatches(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}

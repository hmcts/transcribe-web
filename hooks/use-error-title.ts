import { useEffect } from "react";

/**
 * While `active`, the page title starts "Error: " so a screen reader user who has moved on
 * hears that the page has a problem (AC-X7). Put back when the error clears or the page is left.
 */
export function useErrorTitle(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const before = document.title;
    const marked = before.startsWith("Error: ") ? before : `Error: ${before}`;
    document.title = marked;
    return () => {
      // Leave a title the page has changed since.
      if (document.title === marked) document.title = before;
    };
  }, [active]);
}

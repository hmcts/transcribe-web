/**
 * Say something to a screen reader without a visible toast (AC-X8, P:1716): a save, an
 * upload, a recording that started or stopped.
 *
 * Writes into `#sr-status` (mounted by `components/shell/live-regions.tsx`). The region is
 * cleared first and filled 50 ms later so that saying the same thing twice is announced
 * twice. Does nothing on the server or when the region is not on the page.
 */
export const ANNOUNCE_DELAY_MS = 50;

let pending: ReturnType<typeof setTimeout> | undefined;

export function announce(message: string): void {
  if (typeof document === "undefined") return;
  const region = document.getElementById("sr-status");
  if (!region) return;
  region.textContent = "";
  if (pending !== undefined) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = undefined;
    region.textContent = message;
  }, ANNOUNCE_DELAY_MS);
}

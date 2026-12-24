/**
 * A message for the next Manage page, for a save that ends by moving somewhere else (Add a
 * jurisdiction opens the new jurisdiction). The toast says it for a few seconds; this is the
 * copy that stays on the page (D24: every toast's text also exists on the page). Held in a
 * module variable, so it does not outlive a reload and carries nothing sensitive.
 *
 * A message is for the address it was left for. If the person goes somewhere else instead, the page
 * they reach drops it, and it is dropped after a while in any case, so it never turns up on a page, or
 * at a time, it is not about.
 */
let message: { text: string; to: string; at: number } | null = null;

/** Longer than any page takes to open, and too short for the message to be about something else by then. */
export const FLASH_MS = 30_000;

/** Leave `text` for the page at `to`, the address being opened. */
export function setFlash(text: string, to: string): void {
  message = { text, to, at: Date.now() };
}

/** The message left for the page at `at`, once: whoever asks, it is gone afterwards. */
export function takeFlash(at: string): string | null {
  const left = message;
  message = null;
  if (!left || left.to !== at || Date.now() - left.at > FLASH_MS) return null;
  return left.text;
}

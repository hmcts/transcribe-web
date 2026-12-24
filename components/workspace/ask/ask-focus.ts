/**
 * Putting focus where it belongs when the panel and the bar swap places (AC-X2, AC-X3). The two
 * elements are never on the page together, so after the swap the target is looked up by id. It
 * is retried for a few frames because React mounts it in the commit that follows the click.
 */
export const ASK_BOX_ID = "ask-in";
export const ASK_PILL_ID = "ask-pill";

function focusWhenThere(id: string, caretAtEnd = false, tries = 6): void {
  if (typeof document === "undefined") return;
  const element = document.getElementById(id);
  if (element) {
    element.focus();
    if (caretAtEnd && element instanceof HTMLTextAreaElement) {
      const end = element.value.length;
      element.setSelectionRange(end, end);
    }
    return;
  }
  if (tries > 0) {
    requestAnimationFrame(() => focusWhenThere(id, caretAtEnd, tries - 1));
  }
}

/** Put the cursor at the end of the question box (the panel has just opened, or is docked). */
export function focusAskBox(): void {
  focusWhenThere(ASK_BOX_ID, true);
}

/** Put focus on the minimised bar (the panel has just closed, so focus is not lost to the page). */
export function focusAskPill(): void {
  focusWhenThere(ASK_PILL_ID);
}

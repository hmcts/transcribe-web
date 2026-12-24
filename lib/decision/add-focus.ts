// DIAAT-541, decision-13b: where focus goes when the Add dialog closes (the area-4 criterion "focus
// returns to the placeholder (or the Add button) that opened the dialog"). The button that opened it is
// usually gone once the answer is saved (the chip leaves the text, the row leaves the checklist), so:
//
//  1. the opener, if it is still on the page;
//  2. else the next Add button after it (the same kind of button first: a chip for a chip, a row for a
//     row), in the order the page had them before the save;
//  3. else the checklist's heading.
//
// Every Add button carries `data-add-answer="chip" | "row"` and `data-tag`. Nothing here reads a name,
// a label or an answer: only tags, which are the template's box names.

/** The two kinds of Add button on the page. */
export type AddSurface = "chip" | "row";

export const ADD_BUTTON_SELECTOR = "[data-add-answer]";

/** What the page looked like when the dialog opened. */
export interface AddSnapshot {
  opener: HTMLElement | null;
  surface: AddSurface | null;
  tag: string;
  /** The tags of the Add buttons in the order of the page, first occurrence only. */
  order: string[];
}

function surfaceOf(el: Element | null): AddSurface | null {
  const kind = el?.getAttribute("data-add-answer");
  return kind === "chip" || kind === "row" ? kind : null;
}

/** Take the snapshot: call it when the dialog is asked for, while the opener still has focus. */
export function snapshotAddButtons(
  root: ParentNode,
  opener: Element | null,
  tag: string
): AddSnapshot {
  const order: string[] = [];
  for (const el of root.querySelectorAll<HTMLElement>(ADD_BUTTON_SELECTOR)) {
    const t = el.dataset.tag;
    if (t !== undefined && !order.includes(t)) order.push(t);
  }
  const button = opener instanceof HTMLElement ? opener : null;
  return {
    opener: button,
    surface: surfaceOf(button),
    tag,
    order,
  };
}

/** The checklist's heading, else the tab's own heading: the last place focus can go. */
function headingFallback(root: ParentNode): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>("#decision-checklist-heading") ??
    root.querySelector<HTMLElement>("#workspace-decision-heading")
  );
}

/** The element focus should go to now, or null if the page has nowhere (nothing is then focused). */
export function addFocusTarget(
  root: ParentNode,
  snapshot: AddSnapshot
): HTMLElement | null {
  const { opener } = snapshot;
  if (opener?.isConnected) return opener;
  const rank = snapshot.order.indexOf(snapshot.tag);
  const remaining = Array.from(
    root.querySelectorAll<HTMLElement>(ADD_BUTTON_SELECTOR)
  ).filter((el) => {
    const at = snapshot.order.indexOf(el.dataset.tag ?? "");
    // A button for a tag the page did not have before, or the answered one itself, is not "next".
    return at > rank && el.dataset.tag !== snapshot.tag;
  });
  const sameKind = remaining.find((el) => surfaceOf(el) === snapshot.surface);
  return sameKind ?? remaining[0] ?? headingFallback(root);
}

/** Give focus back (see the top of the file). Returns the element that took it. */
export function restoreAddFocus(
  root: ParentNode,
  snapshot: AddSnapshot
): HTMLElement | null {
  const target = addFocusTarget(root, snapshot);
  target?.focus();
  return target;
}

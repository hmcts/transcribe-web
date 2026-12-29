"use client";

import { useEffect, useRef } from "react";
import {
  focusAskBox,
  focusAskPill,
} from "@/components/workspace/ask/ask-focus";
import { useAsk } from "@/components/workspace/ask/ask-provider";
import { announce } from "@/lib/announce";

export const ASK_FOCUSED_COPY = "Ask about this hearing";

/** A dialog is open: the feedback form, a menu's confirm, a popover (P:5177: `state.overlay`). */
export function dialogIsOpen(): boolean {
  return (
    document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
  );
}

/**
 * Alt+A and Escape for Ask (DIAAT-532; P:5176-5181 and P:5099). Mount it only where Ask is on the
 * page (the slot does): it is a `keydown` on `document` and nothing else.
 *
 * Alt+A: `altKey` and no other modifier, by `code` (so Option+A on a Mac, which types "å", is
 * caught), and no dialog open. It then always `preventDefault`s, because it acts:
 * - minimised: open the panel (or sheet) and put the cursor in the box;
 * - docked: put the cursor in the box and say "Ask about this hearing";
 * - a sheet: close it and return focus to the bar.
 * A modifier added (Ctrl also covers AltGr on Windows), a dialog open, or no hearing: nothing
 * happens and the event is left alone.
 *
 * Escape closes the sheet when no dialog is open and the key was not already used, from inside the
 * sheet or with nothing focused. It does nothing to a docked panel.
 *
 * Known risks (recorded, not solved here): a screen reader, Dragon or a browser access key may take
 * Alt+A first; a person with each confirms (spec section 5, item 17).
 */
export function useAskShortcut(enabled = true): void {
  const ask = useAsk();
  const latest = useRef(ask);
  latest.current = ask;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const current = latest.current;
      if (!current.hearingId) return;
      if (event.code === "KeyA") {
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
          return;
        }
        if (dialogIsOpen()) return;
        event.preventDefault();
        if (current.minimised) {
          current.open();
          focusAskBox();
        } else if (current.docked) {
          focusAskBox();
          announce(ASK_FOCUSED_COPY);
        } else {
          current.close();
          focusAskPill();
        }
        return;
      }
      if (event.key === "Escape") {
        if (event.defaultPrevented || event.isComposing) return;
        if (!current.narrow || current.minimised) return;
        if (dialogIsOpen()) return;
        const target = event.target;
        const inside =
          target instanceof Element
            ? target.closest("#ask-panel") !== null ||
              target === document.body ||
              target === document.documentElement
            : true;
        if (!inside) return;
        event.preventDefault();
        current.close();
        focusAskPill();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}

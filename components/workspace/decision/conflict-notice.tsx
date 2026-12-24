"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

// DIAAT-539, S-5.4, AC-X15: the decision was changed in another window while the judge had words
// here that are not saved. Never overwrite and never discard silently: until a choice is made the
// block keeps the judge's text. Sits in the block, after the textbox (never inside it). It is an
// alert, announced when it appears (a judge typing would otherwise not know why saving stopped). It
// never takes focus from where the judge is: the save that meets the conflict is debounced, so the 409
// can land mid-sentence, and focus moving to a div that cannot be typed in would drop the next
// keystrokes (AC-X15, 2.4.3). It is the next Tab stop after the textbox; only when nothing has focus
// (the page itself) does the first notice take it.

export const CONFLICT_TITLE = "This decision was changed somewhere else.";

/** The block's textbox, found from anything inside the block's group. */
function textboxOf(from: Element): HTMLElement | null {
  const group = from.closest('[data-slot="decision-block"]');
  const box = group?.querySelector('[role="textbox"]');
  return box instanceof HTMLElement ? box : null;
}

export function ConflictNotice({
  label,
  onKeepMine,
  onUseLatest,
}: {
  /** The block's label: the buttons name it, so that several notices on screen do not read alike. */
  label: string;
  /** Save the judge's text again against the decision as it is now (it becomes a newer version). */
  onKeepMine: () => void;
  /** Drop the judge's text and show the one saved elsewhere. */
  onUseLatest: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const notice = ref.current;
    if (!notice) return;
    // Something has focus (the block's textbox, the document, a control): leave it there.
    const active = notice.ownerDocument.activeElement;
    if (active && active !== notice.ownerDocument.body) return;
    // Two blocks in conflict at once: only the first notice (in reading order) takes focus.
    const first = notice.ownerDocument.querySelector(
      '[data-slot="decision-conflict"]'
    );
    if (first === notice) notice.focus();
  }, []);

  // The notice goes away when a choice is made, so focus goes back to the text it was about.
  const choose = (action: () => void) => () => {
    const box = ref.current ? textboxOf(ref.current) : null;
    action();
    box?.focus();
  };

  return (
    <Notice
      ref={ref}
      variant="amber"
      role="alert"
      tabIndex={-1}
      title={CONFLICT_TITLE}
      className="mt-2 font-sans outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      data-slot="decision-conflict"
      actions={
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={choose(onKeepMine)}
          >
            Keep my version <span className="sr-only">{`of “${label}”`}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={choose(onUseLatest)}
          >
            Use the latest <span className="sr-only">{`for “${label}”`}</span>
          </Button>
        </>
      }
    >
      Your words here are not saved. Keep yours to save them as the newest
      version, or use the latest to show what was saved.
    </Notice>
  );
}

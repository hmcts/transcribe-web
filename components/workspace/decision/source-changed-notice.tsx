"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { ResetStatus } from "@/lib/decision/use-autosave";

// DIAAT-539, DA-11: a box the judge edited whose source has changed since ("Details has changed since
// you edited this box"). The edit wins and is kept; the notice offers "Use the filled-in text", which
// takes the edit away so that the box follows its source again (a new version). An edit is never lost
// silently: the words stay until the button is pressed, and a reset that did not happen keeps them.
//
// It sits in the block after the textbox, never inside it (DA-18). It is a status, not an alert: it
// is not urgent and it takes no focus. A failed reset is its own alert line inside it. When the reset
// has happened the notice is gone, so focus goes back to the text it was about.
//
// TODO(content): the sentences are plain stand-ins; the content area owns the final wording.

export const SOURCE_CHANGED_TITLE =
  "Details has changed since you edited this box.";

export const SOURCE_CHANGED_TEXT =
  "Your words are kept. Use the filled-in text to replace them with what the box now says, as a new version.";

export const USE_FILLED_IN_LABEL = "Use the filled-in text";

/** What a reset that did not happen says. `null`: nothing to say (none was tried, or it is on its way). */
export function resetFailureText(
  status: ResetStatus | undefined
): string | null {
  switch (status) {
    case "changed":
      return "This decision was changed somewhere else, so nothing was reset. It now shows the latest version. Your words are still here. Check the box, then try again.";
    case "signed_out":
      return "You've been signed out, so nothing was reset. Your words are still here.";
    case "issued":
      return "This decision has been issued, so it can't be changed. Make a new version first. Your words are still here.";
    case "failed":
      return "The box couldn't be reset. Your words are still here. Try again.";
    default:
      return null;
  }
}

/** The block's textbox, found from anything inside the block's group. */
function textboxOf(from: Element): HTMLElement | null {
  const group = from.closest('[data-slot="decision-block"]');
  const box = group?.querySelector('[role="textbox"]');
  return box instanceof HTMLElement ? box : null;
}

export function SourceChangedNotice({
  label,
  status,
  onUseFilledIn,
}: {
  /** The block's label: the button names it, so that several notices on screen do not read alike. */
  label: string;
  /** A reset in flight (`busy`) or one that did not happen. */
  status?: ResetStatus;
  /** Take the edit away. True when it did. */
  onUseFilledIn: () => Promise<boolean>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const busy = status === "busy";
  const failure = resetFailureText(status);

  const press = async () => {
    if (busy) return;
    // Found now: the notice is gone once the reset has happened.
    const box = ref.current ? textboxOf(ref.current) : null;
    const done = await onUseFilledIn();
    if (done) box?.focus();
  };

  return (
    <Notice
      ref={ref}
      variant="amber"
      title={SOURCE_CHANGED_TITLE}
      className="mt-2 font-sans"
      data-slot="decision-source-changed"
      data-busy={busy ? "true" : undefined}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          // Not `disabled`: focus stays on the button while it works.
          aria-disabled={busy ? "true" : undefined}
          onClick={() => void press()}
        >
          {busy ? "Using the filled-in text…" : USE_FILLED_IN_LABEL}{" "}
          <span className="sr-only">{`for “${label}”`}</span>
        </Button>
      }
    >
      {SOURCE_CHANGED_TEXT}
      {failure ? (
        <span role="alert" className="mt-1 block font-semibold">
          {failure}
        </span>
      ) : null}
    </Notice>
  );
}

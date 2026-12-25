"use client";

import type React from "react";
import { useDictationEnabled } from "@/providers/runtime-flags";

/** The banner's id when it can take focus (`focusable`): the dock's Record control moves here. */
export const DICTATION_SWITCHED_OFF_ID = "dictation-switched-off";

/**
 * Shown on a dictation page that was already open when an administrator switched dictation off (the
 * runtime flag, read again when the tab is refreshed or an API call is refused with 403
 * `dictation_disabled`). Nothing on the page is removed: what the user has typed or dictated stays, so
 * it can be copied out. The API now refuses to save or submit it, and this says why.
 */
export function DictationSwitchedOff({
  focusable = false,
}: {
  /** The workspace's dock sends focus here when Record is used while dictation is off. */
  focusable?: boolean;
} = {}): React.ReactNode {
  if (useDictationEnabled()) return null;
  return (
    <div
      id={focusable ? DICTATION_SWITCHED_OFF_ID : undefined}
      tabIndex={focusable ? -1 : undefined}
      role="alert"
      className="sticky top-[var(--pinned-top)] z-50 border-b border-border bg-destructive/10 px-4 py-3 text-sm text-foreground"
    >
      <strong>Dictation has been switched off.</strong> What you have already
      typed or dictated stays on this page, so copy it somewhere safe now: it
      can no longer be saved or submitted, and starting a new recording will be
      refused.
    </div>
  );
}

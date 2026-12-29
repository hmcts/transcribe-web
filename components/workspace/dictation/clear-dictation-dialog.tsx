"use client";

import { useLayoutEffect, useRef } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/** The dock's Copy text button, which is where focus goes when the Clear dictation button leaves. */
export const DOCK_COPY_TEXT_SLOT = "dock-copy-text";

/**
 * "Clear the dictation?" (S-5.6, DIAAT-333; workspace-27): the dock's Clear dictation and the
 * Copied toast's action ask here first. Clearing empties every section, so it names what it does
 * and says it was copied. While recording it cannot go ahead (the live handler refuses): the
 * dialog says "Pause first, then clear" and the confirm stays shut.
 */
export function ClearDictationDialog({
  open,
  onOpenChange,
  isRecording,
  onClear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isRecording: boolean;
  /** The live handler: clears the page and the draft saved of it. */
  onClear: () => Promise<void>;
}) {
  // The dialog has no trigger of its own, so Radix has nowhere to return focus to: remember what
  // had it (the dock's button, or the Copied toast's) before the dialog takes it.
  const opener = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement;
  }, [open]);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) return;
        // Back to what opened it; when that has gone (Clear dictation is not offered once it has
        // cleared), to its neighbour, Copy text.
        requestAnimationFrame(() => {
          const from = opener.current;
          opener.current = null;
          if (from instanceof HTMLElement && from.isConnected) {
            from.focus();
            return;
          }
          document
            .querySelector<HTMLElement>(`[data-slot="${DOCK_COPY_TEXT_SLOT}"]`)
            ?.focus();
        });
      }}
      title="Clear the dictation?"
      description={
        isRecording
          ? "Pause first, then clear. It cannot be cleared while you are recording."
          : "You've copied it. Clearing it empties every section so you can start the next one."
      }
      cancelLabel="Keep it"
      confirmLabel="Clear dictation"
      destructive
      onConfirm={async () => {
        if (isRecording) throw new Error("recording");
        await onClear();
      }}
    />
  );
}

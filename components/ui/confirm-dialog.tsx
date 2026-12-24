"use client";

import * as React from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export interface ConfirmDialogProps {
  /**
   * Names the thing being acted on: "Leave Immigration and Asylum Chamber?", "Delete
   * Case 123?". A title that says only "Are you sure?" is not a named confirm (AC-X13).
   */
  title: React.ReactNode;
  /** What happens and whether it can be undone. Also the dialog's accessible description. */
  description?: React.ReactNode;
  /** The confirm button's label: a verb that says what it does ("Leave", "Delete record"). */
  confirmLabel: string;
  /** The cancel button's label. */
  cancelLabel?: string;
  /** A destructive confirm is the solid danger button (white on `--bn-danger-solid`). */
  destructive?: boolean;
  /**
   * Runs when the person confirms. The dialog closes when it returns or its promise
   * resolves. If it throws or rejects the dialog stays open, so the caller can show the
   * error and the person can try again or cancel; the caller owns the error message.
   */
  onConfirm: () => void | Promise<void>;
  /**
   * Something the person fills in before confirming (a choice of what to act on). It sits
   * between the description and the buttons. A confirm that cannot go ahead yet (nothing
   * chosen) says why in here and throws from `onConfirm`, so the dialog stays open.
   */
  children?: React.ReactNode;
  /** The element that opens the dialog (a button). Omit it to control `open` yourself. */
  trigger?: React.ReactNode;
  /** Controlled open state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * A confirmation that names the thing (DIAAT-550a, AC-X13).
 *
 * Cancel is on the left and takes focus first (Radix puts it there, so Enter does not
 * confirm a destructive action by accident); the confirm button is on the right. Put a
 * destructive action in an overflow menu or a danger zone, never beside a Save button
 * (AC-X13); this dialog is the step after it.
 *
 * It is a Radix alert dialog, so focus is trapped, Escape cancels and focus returns to
 * the opener. The backdrop does not pass clicks to an ancestor.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  children,
  trigger,
  open: openProp,
  onOpenChange,
}: ConfirmDialogProps) {
  const [openState, setOpenState] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : openState;

  // Controlled with no `trigger` (opened from a menu item or a button the caller owns), Radix has
  // no trigger to give focus back to and leaves it on the page body (WCAG 2.4.3). Remember what
  // had focus when the dialog opened, before Radix moves focus into it, and put it back on close.
  const opener = React.useRef<HTMLElement | null>(null);
  const wasOpen = React.useRef(false);
  const content = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      const active = document.activeElement;
      opener.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
    }
    wasOpen.current = open;
  }, [open]);

  const setOpen = (next: boolean) => {
    if (!controlled) setOpenState(next);
    onOpenChange?.(next);
  };

  const confirm = async (event: React.MouseEvent) => {
    // Radix would close the dialog straight away; wait for the caller's work instead.
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
      setOpen(false);
    } catch {
      // Stay open. The caller shows its own error (see `onConfirm`).
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog
      open={open}
      // Not while the work is running: Escape or a click outside must not hide an
      // action that is still in flight.
      onOpenChange={(next) => {
        if (busy && !next) return;
        setOpen(next);
      }}
    >
      {trigger ? (
        <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      ) : null}
      {/* Not `aria-busy`: that on an ancestor of a live region (a `children` status such as
          "Leaving...") holds its announcements back. The buttons are disabled while busy. */}
      <AlertDialogContent
        ref={content}
        onCloseAutoFocus={(event) => {
          // With a `trigger`, Radix returns focus to it. Without one, return it to the opener
          // if it is still on the page (a confirmed removal may have taken it away), but only
          // when nobody has taken focus: a caller that moved it on purpose in `onConfirm` (to a
          // summary, a heading or a row button) keeps it there.
          if (trigger) return;
          const target = opener.current;
          opener.current = null;
          const active = document.activeElement;
          const nobodyTookFocus =
            !active ||
            active === document.body ||
            !!content.current?.contains(active);
          if (nobodyTookFocus && target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? (
            <AlertDialogDescription>{description}</AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "danger-solid" : "default"}
            disabled={busy}
            onClick={confirm}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

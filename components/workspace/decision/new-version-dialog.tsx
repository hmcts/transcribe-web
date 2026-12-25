"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Notice } from "@/components/ui/notice";
import type { ActionFailure } from "@/components/workspace/decision/use-decision-state";
import {
  KEEP_ISSUED_LABEL,
  NEW_VERSION_BODY,
  NEW_VERSION_LABEL,
  NEW_VERSION_TITLE,
} from "@/lib/decision/status-actions";

// DIAAT-542 AC 4.3.2, 4.3.4 (D28, DA-13): the named dialog that asks before an issued decision is
// reopened. Cancel is "Keep it issued" and takes focus first (Radix puts it there), so Enter does not
// make a version by accident. A failure stays inside the dialog, as a persistent alert, with the
// buttons still there to try again or to keep it issued (AC-X15: nothing is lost).
//
// Focus after it closes is the caller's (`onCloseAutoFocus`): on success the toolbar's saved line, since
// the button that opened it is gone by then.

export function NewVersionDialog({
  open,
  onOpenChange,
  onConfirm,
  busy,
  failure,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolves true when the new version was made (the dialog then closes); false keeps it open. */
  onConfirm: () => Promise<boolean>;
  busy: boolean;
  failure: ActionFailure | null;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <AlertDialog
      open={open}
      // Not while the call is out: Escape must not hide an action still in flight.
      onOpenChange={(next) => {
        if (busy && !next) return;
        onOpenChange(next);
      }}
    >
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{NEW_VERSION_TITLE}</AlertDialogTitle>
          <AlertDialogDescription>{NEW_VERSION_BODY}</AlertDialogDescription>
        </AlertDialogHeader>
        {failure ? (
          <Notice variant="red" data-slot="decision-new-version-failed">
            {failure.text}
            {failure.requestId ? (
              <>
                {" "}
                <span className="whitespace-nowrap">
                  Reference {failure.requestId}
                </span>
              </>
            ) : null}
          </Notice>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel aria-disabled={busy || undefined}>
            {KEEP_ISSUED_LABEL}
          </AlertDialogCancel>
          <AlertDialogAction
            aria-disabled={busy || undefined}
            onClick={async (event) => {
              // Radix would close at once; wait for the server instead.
              event.preventDefault();
              if (busy) return;
              if (await onConfirm()) onOpenChange(false);
            }}
          >
            {NEW_VERSION_LABEL}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

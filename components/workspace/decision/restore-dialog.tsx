"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { DecisionError } from "@/lib/decision/errors";

// DIAAT-543 (Restore, P:2915-2919 with the copy corrected for DA-12): "Restore version n?".
//
// DA-12: a restore puts back the decision's own edits and quotes. It never writes the answers in
// Details or the notes, so the text must not promise them ("version n's text and answers" in the
// prototype is wrong and is not shipped). The tests pin that the word "answers" is only in the
// sentence that says they are not changed.
//
// The two footer buttons are the prototype's: "Back to versions" and "Restore version n". The first
// closes this dialog and the list is where it was; Escape does the same. A failure is plain words in
// the dialog with Try again, and nothing was changed (the API writes nothing on a refusal).
//
// TODO(content): the sentences are the spec's; the content area owns the final wording (D24).

export function restoreTitle(number: number): string {
  return `Restore version ${number}?`;
}

export function restoreText(number: number): string {
  return `This makes a new version with version ${number}'s edits and quotes. The current version is kept in the list. Your answers in Details and your notes aren't changed.`;
}

/** What went wrong, in words, with the API's reference for support when it gave one. */
export interface RestoreFailure {
  message: string;
  requestId?: string;
}

/** The refusals after which the list is out of date: the dialog closes and the list is read again. */
export function isStaleRefusal(error: unknown): error is DecisionError {
  return (
    error instanceof DecisionError &&
    (error.code === "decision_changed" ||
      error.code === "decision_issued" ||
      error.code === "version_not_found")
  );
}

/** The sentence for a refusal that leaves the list out of date. */
export function staleRefusalText(error: DecisionError, number: number): string {
  if (error.code === "decision_issued") {
    return "This decision has been issued, so nothing can be restored. The list is up to date.";
  }
  if (error.code === "version_not_found") {
    return `Version ${number} can't be found any more. The list is up to date.`;
  }
  return `This decision changed while you were looking at the list. The list is up to date. Choose Restore again if you still want version ${number}.`;
}

/** The failure a person can act on: try again, or know that nothing was changed. */
export function restoreFailureOf(
  error: unknown,
  number: number
): RestoreFailure {
  const requestId =
    error instanceof DecisionError && error.requestId
      ? error.requestId
      : undefined;
  if (error instanceof DecisionError) {
    if (
      error.code === "template_not_available" ||
      error.code === "template_file_missing"
    ) {
      return {
        message: `Version ${number} can't be restored because this decision's template isn't available. Nothing was changed.`,
        requestId,
      };
    }
    if (error.status === 0) {
      return {
        message: `Version ${number} couldn't be restored. Check your connection, then try again. Nothing was changed.`,
        requestId,
      };
    }
  }
  return {
    message: `Version ${number} couldn't be restored. Nothing was changed. Try again.`,
    requestId,
  };
}

/** The words the judge typed could not be saved first, so nothing was sent: the dialog stays, with Try again. */
export function restoreUnsavedFailure(number: number): RestoreFailure {
  return {
    message: `Your latest changes haven't been saved yet, so version ${number} wasn't restored. Nothing was changed. Try again once they are saved.`,
  };
}

export function RestoreDialog({
  number,
  busy,
  failure,
  onBack,
  onRestore,
  onCloseAutoFocus,
}: {
  /** The version to put back; null while the dialog is closed. */
  number: number | null;
  busy: boolean;
  failure: RestoreFailure | null;
  /** "Back to versions", Escape and Close: the list is where it was. */
  onBack: () => void;
  onRestore: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Dialog
      open={number !== null}
      onOpenChange={(next) => {
        // A restore in flight is not cancelled by closing: the dialog stays until it has answered.
        if (!next && !busy) onBack();
      }}
    >
      {number === null ? null : (
        <DialogContent
          data-slot="decision-restore-dialog"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <DialogHeader>
            <DialogTitle>{restoreTitle(number)}</DialogTitle>
            <DialogDescription>{restoreText(number)}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p
              role="status"
              aria-live="polite"
              className="text-sm text-muted-foreground empty:hidden"
            >
              {busy ? `Restoring version ${number}…` : ""}
            </p>
            {failure ? (
              <Notice
                variant="red"
                data-slot="decision-restore-failed"
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-disabled={busy || undefined}
                    onClick={() => {
                      if (!busy) onRestore();
                    }}
                  >
                    Try again
                  </Button>
                }
              >
                {failure.message}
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
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy) onBack();
              }}
            >
              Back to versions
            </Button>
            <Button
              type="button"
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy) onRestore();
              }}
            >
              Restore version {number}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

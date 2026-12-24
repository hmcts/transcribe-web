"use client";

import { useEffect, useRef, useState } from "react";
import { AlertDialogBody } from "@/components/ui/alert-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FOCUS_RING } from "@/components/ui/focus";
import { Notice } from "@/components/ui/notice";
import {
  bulkDelete,
  DELETE_DOWNLOADED_NOTE,
  type DeleteFailure,
  deleteDescription,
  deleteEntryLabel,
} from "@/lib/hearings/actions";
import type { HearingListItem } from "@/lib/hearings/types";
import { cn } from "@/lib/utils";
import { useRedesignFlag } from "@/providers/runtime-flags";

// DIAAT-548b, hearings-7: the confirm for Delete… (a row's menu or the bulk
// bar), P:2289-2299 and P:2943-2950.
//
// - The kit's `ConfirmDialog`, controlled, with the list of hearings in its
//   children slot. It is mounted by the page (not by a row), so a backdrop or
//   Cancel click can never reach a row's click-to-navigate handler; the kit's
//   overlay also stops the click (shell-9).
// - Names every hearing and says plainly that the deletion is permanent (D4).
// - Deletions run one at a time (`onConfirm`). The report is shown in this
//   dialog, not only in a toast: "Deleted k of n." and, for what failed, the
//   reason for each, with Try again (only the failed ones) and Close. A report
//   with failures throws from `onConfirm`, which is how the kit keeps the
//   dialog open; the buttons are the kit's `busy` state while it runs, so
//   Escape and a backdrop click do nothing until it is done.
// - Cancel is first and takes focus (Radix), so Enter cannot delete by accident.
//
// The page owns what happens to the list: `onDeleted` is told the rows that
// were deleted after each pass, `onClose` when the dialog goes away.

type Phase = "confirm" | "running" | "result";

export interface DeleteDialogClose {
  /** How many rows were deleted in all (over every try). */
  deleted: number;
  /** Rows that could not be deleted (they stay selected). */
  failed: number;
  /** The total the dialog was opened with. */
  total: number;
}

export function DeleteDialog({
  items,
  scope,
  onDeleted,
  onClose,
}: {
  items: readonly HearingListItem[];
  /** "row": the title names the row. "bulk": the title counts the rows. */
  scope: "row" | "bulk";
  /** Rows deleted by the last pass, to leave the list and the selection. */
  onDeleted: (deleted: readonly HearingListItem[]) => void | Promise<void>;
  onClose: (summary: DeleteDialogClose) => void;
}) {
  const total = items.length;
  // With hearing_records on the confirm names what goes with a hearing (D4).
  const hearingRecords = useRedesignFlag("hearing_records");
  const [phase, setPhase] = useState<Phase>("confirm");
  const [progress, setProgress] = useState(0);
  const [deletedCount, setDeletedCount] = useState(0);
  const [failures, setFailures] = useState<DeleteFailure[]>([]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  // The latest numbers for a close that happens in an async tail.
  const deletedRef = useRef(0);
  const failedRef = useRef(0);

  const title =
    scope === "row" && total === 1
      ? `Delete ${items[0].reference}?`
      : `Delete ${total} ${total === 1 ? "hearing" : "hearings"}?`;
  const keepLabel = total === 1 ? "Keep it" : "Keep them";
  const confirmLabel = total === 1 ? "Delete" : `Delete ${total}`;

  // The kit disables the confirm button while the work runs: keep focus inside
  // the dialog, then on the report when it is shown.
  useEffect(() => {
    if (phase === "running") bodyRef.current?.focus();
    if (phase === "result") resultRef.current?.focus();
  }, [phase]);

  const run = async (targets: readonly HearingListItem[]) => {
    setPhase("running");
    setProgress(0);
    const outcome = await bulkDelete(targets, (done) => setProgress(done));
    deletedRef.current += outcome.deleted.length;
    failedRef.current = outcome.failed.length;
    setDeletedCount(deletedRef.current);
    setFailures(outcome.failed);
    if (outcome.deleted.length > 0) {
      try {
        await onDeleted(outcome.deleted);
      } catch (error) {
        console.error("Error refreshing the list:", error);
      }
    }
    if (outcome.failed.length === 0) return; // the kit closes the dialog
    setPhase("result");
    // Keeps the kit's dialog open on the report.
    throw new Error("Some hearings could not be deleted");
  };

  // Try again goes at only the rows that failed.
  const confirm = () =>
    run(phase === "result" ? failures.map((failure) => failure.item) : items);

  return (
    <ConfirmDialog
      open
      title={title}
      description={
        phase === "result"
          ? "Some hearings couldn't be deleted."
          : deleteDescription(items, { hearingRecords })
      }
      confirmLabel={phase === "result" ? "Try again" : confirmLabel}
      cancelLabel={phase === "result" ? "Close" : keepLabel}
      destructive
      onConfirm={confirm}
      // Not while a delete is in flight: the kit ignores it then.
      onOpenChange={(next) => {
        if (next) return;
        onClose({
          deleted: deletedRef.current,
          failed: failedRef.current,
          total,
        });
      }}
    >
      <AlertDialogBody>
        <div
          ref={bodyRef}
          tabIndex={-1}
          className="space-y-3 focus:outline-none"
        >
          {phase === "result" ? (
            <>
              <p
                ref={resultRef}
                tabIndex={-1}
                className="text-sm font-medium focus:outline-none"
              >
                Deleted {deletedCount} of {total}.
              </p>
              <div>
                <p className="mb-1 text-sm font-medium">
                  These couldn't be deleted:
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {failures.map(({ item, reason }) => (
                    <li key={item.key}>
                      <span className="font-medium">{item.reference}</span>:{" "}
                      {reason}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <>
              <section
                aria-label={
                  total === 1 ? "Hearing to delete" : "Hearings to delete"
                }
                // A scrolling region has to be reachable by keyboard.
                tabIndex={0}
                className={cn(
                  "max-h-48 overflow-y-auto rounded-md border border-border p-3",
                  FOCUS_RING
                )}
              >
                <ul className="space-y-1 text-sm">
                  {items.map((item) => (
                    <li key={item.key} className="wrap-anywhere">
                      {deleteEntryLabel(item)}
                    </li>
                  ))}
                </ul>
              </section>
              <Notice variant="neutral">{DELETE_DOWNLOADED_NOTE}</Notice>
              {phase === "running" ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Deleting {Math.min(progress + 1, total)} of {total}…
                </p>
              ) : null}
            </>
          )}
        </div>
      </AlertDialogBody>
    </ConfirmDialog>
  );
}

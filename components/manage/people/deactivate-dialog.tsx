"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { deactivateDialogText } from "@/lib/manage/deactivation";

/**
 * The named confirm before a person is deactivated (manageother-32, D35, AC-X13; P:4003).
 * Deactivation is account-wide, so it says so. The API's reason if it refuses (403
 * `assignment_not_allowed`: the person has roles in other jurisdictions too, or
 * `cannot_deactivate_self`) is shown inside, and the dialog stays open, because `onConfirm`
 * throws. Reactivate has no dialog: it gives nothing up (BD-9).
 */
export function DeactivateDialog({
  name,
  error,
  onConfirm,
  onClose,
}: {
  /** The person as the table names them (with the email when another row shares the name). */
  name: string;
  error: string | null;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const text = deactivateDialogText(name);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={text.title}
      description={text.description}
      cancelLabel="Keep"
      confirmLabel="Deactivate"
      destructive
      onConfirm={onConfirm}
    >
      {error ? (
        <p
          role="alert"
          className="text-sm text-[color:var(--bn-danger,hsl(var(--destructive)))]"
        >
          {error}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

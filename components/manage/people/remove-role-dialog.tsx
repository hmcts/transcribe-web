"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { AdminAssignment, AdminUser } from "@/lib/admin-users-api";
import { removeRoleDialogText } from "@/lib/manage/deactivation";

/**
 * The named confirm before a role is removed (manageother-32, D35, AC-X13; P:4004-4009). On
 * the caller's own row it names what they would lose. "Keep" has focus first (Radix's alert
 * dialog); the API's reason (it refuses the role the caller is acting in, 403
 * `assignment_not_allowed`) is shown inside and the dialog stays open, because `onConfirm`
 * throws.
 */
export function RemoveRoleDialog({
  user,
  personName,
  assignment,
  isMe,
  jurisdictionName,
  error,
  onConfirm,
  onClose,
}: {
  user: AdminUser;
  /** The person as the table names them (with the email when another row shares the name). */
  personName: string;
  assignment: AdminAssignment;
  isMe: boolean;
  jurisdictionName: string | null;
  error: string | null;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const text = removeRoleDialogText({
    person: user,
    personName,
    assignment,
    isMe,
    jurisdictionName,
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={text.title}
      description={text.description}
      cancelLabel="Keep"
      confirmLabel="Remove role"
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

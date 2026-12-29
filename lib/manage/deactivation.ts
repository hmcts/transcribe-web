import { grantsText } from "@/lib/access/assignable-roles";
import { roleLabel } from "@/lib/access/types";
import type { AdminAssignment, AdminUser } from "@/lib/admin-users-api";
import { personTitle, whereLabel } from "@/lib/manage/people";

// M-2, S-6.2 (manageother-32, D35): when People offers Deactivate, and the words of the
// Remove role, Deactivate and Reactivate dialogs and status lines. No role name decides
// anything here (`no-role-strings.test.ts`): what a caller may assign comes from the API.

/**
 * Whether the People menu offers Deactivate for `user`. It follows the API
 * (`set_user_active`, DIAAT-406 rule 10, D35): never the caller's own row (403
 * `cannot_deactivate_self`), never someone who has not signed in yet, never someone already
 * deactivated (Reactivate is offered instead), and not when a role the list shows is one the
 * caller may not assign (this covers an administrator's role, and DIAAT-407's protected one).
 *
 * What the list cannot show: a jurisdiction administrator is only sent the roles in their own
 * jurisdiction, so "this person has roles elsewhere too" cannot be known here. Deactivate is
 * offered, and the API's 403 `assignment_not_allowed` reason is shown in the dialog, which
 * stays open (D35).
 */
export function canDeactivateHere(
  user: Pick<AdminUser, "id" | "pending" | "is_active" | "assignments">,
  context: { assignable: readonly string[]; myId: string | undefined }
): boolean {
  if (user.id === context.myId) return false;
  if (user.pending || !user.is_active) return false;
  return user.assignments.every((a) => context.assignable.includes(a.role));
}

/** The Deactivate dialog (P:4003, with the sentence that says it is account-wide). */
export function deactivateDialogText(name: string): {
  title: string;
  description: string;
} {
  return {
    title: `Deactivate ${name}?`,
    description:
      "They won’t be able to use BenchNotes until they’re reactivated. Their roles are kept. This switches off their account everywhere, in every jurisdiction.",
  };
}

export const deactivatedText = (name: string) => `Deactivated ${name}`;

/** Reactivate has no confirm (it gives nothing up; BD-9), so this is all it says. */
export const reactivatedText = (name: string) =>
  `Reactivated ${name}. Their roles are back.`;

/**
 * The Remove role dialog (P:4004-4009). For the caller's own row it says what they would lose
 * and that another administrator would have to give it back.
 */
export function removeRoleDialogText(input: {
  person: Pick<AdminUser, "name" | "email">;
  /** The person's name as the table shows it, with the email when another row shares the name. */
  personName?: string;
  assignment: Pick<AdminAssignment, "role" | "jurisdiction">;
  isMe: boolean;
  /** The jurisdiction's name, if the page knows it; otherwise its code. */
  jurisdictionName: string | null;
}): { title: string; description: string } {
  const role = roleLabel(input.assignment.role);
  const where =
    input.jurisdictionName ?? whereLabel(input.assignment.jurisdiction);
  if (input.isMe) {
    return {
      title: `Remove your own ${role} role?`,
      description: `You’ll lose access to ${grantsText(input.assignment.role)} in ${where} straight away. Another administrator would have to give it back.`,
    };
  }
  const name = input.personName ?? personTitle(input.person);
  return {
    title: `Remove ${role}?`,
    description: `${name} will no longer be a ${role.toLowerCase()} in ${where}.`,
  };
}

import type { AdminUser } from "@/lib/admin-users-api";

// M-12, S-6.13 (manageother-12): what the All accounts table shows for an account, worked out
// from what `GET /api/admin/users` returns for a caller with `accounts.manage`. The web
// decides nothing from a role's name (`no-role-strings.test.ts`), and it never names the
// system administrator role: the API does not list such an account (DIAAT-389) and refuses
// to deactivate one (DIAAT-407), so there is no row and no button for it to hide.

/** The prototype's subtitle (P:4243), with the live sentence about roles being kept. */
export const ACCOUNTS_SUBTITLE =
  "Everyone who uses BenchNotes, in every jurisdiction. A deactivated person can’t use it at all until reactivated. Their roles are kept.";

/** What a row says when the account holds no role at all (an account can: its roles are only removed elsewhere). */
export const NO_ROLES_TEXT = "No roles";

/**
 * The Jurisdictions cell (the live `whereLabel`, once per account): the distinct codes of the
 * account's assignments, in the order they first appear, or "All jurisdictions" when any
 * assignment is global (a global role covers every jurisdiction, so the codes would add nothing).
 */
export function jurisdictionsLabel(
  user: Pick<AdminUser, "assignments">
): string {
  if (user.assignments.length === 0) return NO_ROLES_TEXT;
  if (user.assignments.some((a) => a.jurisdiction === null)) {
    return "All jurisdictions";
  }
  const codes: string[] = [];
  for (const assignment of user.assignments) {
    const code = assignment.jurisdiction?.code;
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes.join(", ");
}

/**
 * Whether Deactivate or Reactivate is offered: never on the caller's own row (the API answers
 * 403 `cannot_deactivate_self`), and never for an account that has not signed in yet (there is
 * nothing to switch off; live). Anything else the API would refuse (DIAAT-407) comes back as its
 * own message, shown as it is.
 */
export function canToggleAccount(
  user: Pick<AdminUser, "id" | "pending">,
  myId: string | undefined
): boolean {
  return !user.pending && user.id !== myId;
}

/** The title and body of the Deactivate confirm (P:4251). */
export function deactivateConfirm(name: string): {
  title: string;
  description: string;
} {
  return {
    title: `Deactivate ${name} everywhere?`,
    description:
      "They won’t be able to use BenchNotes in any jurisdiction until reactivated. Their roles are kept.",
  };
}

/** The status line and toast after a change. */
export function toggledText(name: string, active: boolean): string {
  return `${active ? "Reactivated" : "Deactivated"} ${name}`;
}

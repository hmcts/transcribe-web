import type { BadgeProps } from "@/components/ui/badge";
import { type JurisdictionRef, roleLabel } from "@/lib/access/types";
import type { AdminAssignment, AdminUser } from "@/lib/admin-users-api";

// M-2, S-6.2 (manageother-8): what the People table shows for a person, worked out from
// what `GET /api/admin/users` and `GET /api/admin/roles` return. No role name decides
// anything here (`no-role-strings.test.ts`): the roles a caller may assign, and which of
// them can be in a test group, come from the API.

/** The second sentence of the subtitle, also the Add or give roles drawer's description. */
export const CHANGE_TAKES_EFFECT =
  "A change takes effect for the person within a few minutes, when their session next refreshes.";

/** The prototype's subtitle (P:3969), with the jurisdiction's name. */
export function peopleSubtitle(jurisdictionName: string | null): string {
  return `Who can use BenchNotes in ${jurisdictionName ?? "this jurisdiction"}, and what they can do. ${CHANGE_TAKES_EFFECT}`;
}

/**
 * The live sentence that follows the first (`TAKES_EFFECT`, `components/admin/users-panel.tsx`),
 * kept as the hint under the add button. A test holds the two together.
 */
export const ADDED_BY_EMAIL_HINT =
  "People added by email get their roles when they first sign in.";

/** The title of a person: their name, or their email when the account has none. */
export function personTitle(user: Pick<AdminUser, "name" | "email">): string {
  return user.name?.trim() || user.email;
}

/**
 * What a screen reader is told a person is, in a control's name. The title (their name, or
 * their email) when that tells the people on the page apart; the name with the email in
 * brackets when another person on the page has the same name, so two buttons never share a
 * name (WCAG 2.4.6, 4.1.2). Returns the function to ask for a user of `users`.
 */
export function personLabels(
  users: readonly Pick<AdminUser, "id" | "name" | "email">[]
): (user: Pick<AdminUser, "name" | "email">) => string {
  const seen = new Map<string, number>();
  for (const user of users) {
    const name = user.name?.trim().toLowerCase();
    if (name) seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  return (user) => {
    const name = user.name?.trim();
    if (name && (seen.get(name.toLowerCase()) ?? 0) > 1) {
      return `${name} (${user.email})`;
    }
    return personTitle(user);
  };
}

/** Up to two capital letters for the avatar (decoration: it is `aria-hidden`). */
export function initialsOf(user: Pick<AdminUser, "name" | "email">): string {
  const source = user.name?.trim() || user.email.split("@")[0] || "?";
  const letters = source
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "");
  return letters.join("").toUpperCase() || "?";
}

/**
 * The words of a role chip: the role's label (`roleLabel`, never the stored string). The
 * jurisdiction is the page's own, so it is left out for the one being worked in, and kept
 * (" in ET") for any other, which the API only lists for a caller who can see several.
 */
export function chipText(
  assignment: Pick<AdminAssignment, "role" | "jurisdiction">,
  activeCode: string | null
): string {
  const label = roleLabel(assignment.role);
  const where = assignment.jurisdiction;
  if (where && where.code === activeCode) return label;
  return `${label} in ${where ? where.code : "All jurisdictions"}`;
}

/** The label of a jurisdiction for a sentence ("in Immigration and Asylum Chamber"). */
export function whereLabel(jurisdiction: JurisdictionRef | null): string {
  return jurisdiction ? jurisdiction.code : "All jurisdictions";
}

export interface ChipRules {
  /** The roles the API says the caller may assign (and so remove). */
  assignable: readonly string[];
  /** Of those, the ones that can be in a jurisdiction's test group. */
  testerRoles: readonly string[];
  /** The jurisdictions the caller manages: a role elsewhere is not theirs to change. */
  scope: readonly string[];
}

/** The live `removable` rule: an assignable role, in a jurisdiction in the caller's scope. */
export function canRemoveAssignment(
  assignment: Pick<AdminAssignment, "role" | "jurisdiction">,
  rules: Pick<ChipRules, "assignable" | "scope">
): boolean {
  return (
    rules.assignable.includes(assignment.role) &&
    rules.scope.includes(assignment.jurisdiction?.code ?? "")
  );
}

/** The live `testable` rule: removable, and a role the API says can be in a test group. */
export function canTestAssignment(
  assignment: Pick<AdminAssignment, "role" | "jurisdiction">,
  rules: ChipRules
): boolean {
  return (
    canRemoveAssignment(assignment, rules) &&
    rules.testerRoles.includes(assignment.role)
  );
}

export type PersonStatus = "pending" | "active" | "deactivated";

/** Not signed in yet comes first: a pending account is never "deactivated" (live). */
export function statusOf(
  user: Pick<AdminUser, "pending" | "is_active">
): PersonStatus {
  if (user.pending) return "pending";
  return user.is_active ? "active" : "deactivated";
}

export const STATUS_TEXT: Record<PersonStatus, string> = {
  active: "Active",
  // The epic says "Invited"; the live screen and the prototype's rendering say this (BD-8).
  pending: "Not signed in yet",
  deactivated: "Deactivated",
};

export const STATUS_VARIANT: Record<
  PersonStatus,
  NonNullable<BadgeProps["variant"]>
> = {
  active: "green",
  pending: "blue",
  deactivated: "neutral",
};

/** What an empty list says, by what narrowed it (live wording). */
export function emptyText(filters: {
  search: string;
  testGroupOnly: boolean;
}): string {
  if (filters.search) return "Nobody matches that search.";
  if (filters.testGroupOnly) return "Nobody is in the test group yet.";
  return "No users yet.";
}

/** The polite line a screen reader hears after a search or the test-group filter changed the list. */
export function resultsStatus(total: number): string {
  if (total === 0) return "No people match";
  return `${total} ${total === 1 ? "person matches" : "people match"}`;
}

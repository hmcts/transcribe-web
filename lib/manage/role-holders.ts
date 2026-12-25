import type { PickedUser } from "@/components/admin/user-picker";
import { typedEmail } from "@/components/admin/user-picker";
import type { AdminUser } from "@/lib/admin-users-api";

// The messages of the role-holder blocks (Super administrators, M-12; the jurisdiction
// administrators on the Edit page, manageother-18). Pure, so a test can hold the wording.

export const SIGN_IN_EMAIL_REQUIRED = "Enter a sign-in email";
export const SIGN_IN_EMAIL_FORMAT =
  "Enter a sign-in email in the right format, like name@justice.gov.uk";
export const TAKES_EFFECT_HINT =
  "A change takes effect for the person within a few minutes, when their session next refreshes.";
export const TRUNCATED_NOTE =
  "This list may be incomplete: the user list is long, and only the first part was read.";

/** "a super administrator", "an administrator". */
export function withArticle(noun: string): string {
  return /^[aeiou]/i.test(noun) ? `an ${noun}` : `a ${noun}`;
}

/** The name a holder is called by: their name, else their email. */
export function holderName(holder: Pick<AdminUser, "name" | "email">): string {
  return holder.name?.trim() || holder.email;
}

/** Whether `who` is already among `holders` (a chosen account, or a typed address, any case). */
export function alreadyHolds(
  holders: readonly Pick<AdminUser, "id" | "email">[],
  who: PickedUser
): boolean {
  if (who.user) {
    const id = who.user.id;
    return holders.some((h) => h.id === id);
  }
  const email = typedEmail(who);
  return email
    ? holders.some((h) => h.email.trim().toLowerCase() === email)
    : false;
}

/**
 * What is wrong with the Add box, or null. Validated on submit, never by disabling the button
 * (AC-X7): nothing typed, not an email, or already a holder.
 */
export function addError(
  who: PickedUser,
  holders: readonly Pick<AdminUser, "id" | "email">[] | null,
  noun: string
): string | null {
  if (who.user) {
    return alreadyHolds(holders ?? [], who)
      ? `${who.user.email} is already ${withArticle(noun)}`
      : null;
  }
  const typed = who.email.trim();
  if (!typed) return SIGN_IN_EMAIL_REQUIRED;
  const email = typedEmail(who);
  if (!email) return SIGN_IN_EMAIL_FORMAT;
  return alreadyHolds(holders ?? [], who)
    ? `${email} is already ${withArticle(noun)}`
    : null;
}

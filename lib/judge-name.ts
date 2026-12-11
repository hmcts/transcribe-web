import { getJudgeNameFromEmail } from "@/lib/utils";
import type { User } from "@/src/api/generated";

/**
 * How a judge's name is shown on hearing documents: the name they chose
 * (`preferred_name`, saved against them by the API), else the one worked out from
 * their email as before. Hearing Details fills its name fields with it, and the
 * transcript labels the judge with it. The API prints the same name for {{Judge}}.
 */

/** The API's limit on a saved name. */
export const PREFERRED_NAME_MAX = 200;

/** Where a judge sees and changes their saved name. */
export const YOUR_DETAILS_HREF = "/your-details";

type Person = Pick<User, "email" | "preferred_name"> | null | undefined;

/** The name the judge saved, or "" if they have not. */
export function savedJudgeName(user: Person): string {
  return user?.preferred_name?.trim() ?? "";
}

/** The name worked out from the judge's email (what BenchNotes used before). */
export function judgeNameFromEmail(user: Person): string {
  return user?.email ? getJudgeNameFromEmail(user.email) : "";
}

/** The name to fill in on Hearing Details. */
export function judgeDisplayName(user: Person): string {
  return savedJudgeName(user) || judgeNameFromEmail(user);
}

/** The transcript's label for the judge: their saved name as they wrote it, else
 * the word Judge and the name from their email. */
export function judgeSpeakerLabel(user: Person, fallback: string): string {
  const saved = savedJudgeName(user);
  if (saved) return saved;
  const fromEmail = judgeNameFromEmail(user);
  return fromEmail ? `Judge ${fromEmail}` : fallback;
}

/** The name as it will be saved: one line, single spaces. */
export function tidyName(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(" ");
}

/** What is wrong with a name typed to be saved, or null. */
export function nameProblem(text: string): string | null {
  const name = tidyName(text);
  if (!name) return "Enter the name to show on hearing documents.";
  if (name.length > PREFERRED_NAME_MAX) {
    return `The name must be ${PREFERRED_NAME_MAX} characters or fewer.`;
  }
  return null;
}

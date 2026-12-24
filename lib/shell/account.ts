import { type Assignment, roleLabel } from "@/lib/access/types";

// DIAAT-550b, S-1.3 (shell-12): what the avatar and its menu say about the person. Pure code.

/** The first letter of a word, whole (a letter outside the Basic Multilingual Plane is one). */
function firstLetter(word: string): string {
  return Array.from(word)[0]?.toLocaleUpperCase() ?? "";
}

/**
 * The initials on the avatar: the first letters of the first two words of the name, else the
 * first letters of the first two words of the email's local part (`some.one@x` is "SO"). One
 * word gives one letter. Nothing to go on gives "?", so the button is never empty.
 */
export function initialsOf(user: {
  name?: string | null;
  email?: string | null;
}): string {
  const fromName = (user.name ?? "").split(/\s+/).filter(Boolean);
  const local = (user.email ?? "").split("@")[0] ?? "";
  const words =
    fromName.length > 0
      ? fromName
      : local.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.slice(0, 2).map(firstLetter).join("") || "?";
}

/** The name the menu shows: the name, else the email, else a plain word. */
export function displayNameOf(user: {
  name?: string | null;
  email?: string | null;
}): string {
  return user.name?.trim() || user.email?.trim() || "Your account";
}

/**
 * The global roles (those with no jurisdiction, shown under "All jurisdictions") as the menu's
 * muted line, joined by ", ", each once. Nothing: null, and the menu says how the person signed in.
 */
export function globalRolesLine(assignments: Assignment[]): string | null {
  const labels: string[] = [];
  for (const assignment of assignments) {
    if (assignment.jurisdiction !== null) continue;
    const label = roleLabel(assignment.role);
    if (!labels.includes(label)) labels.push(label);
  }
  return labels.length > 0 ? labels.join(", ") : null;
}

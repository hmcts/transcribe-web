import { getEnv } from "@/lib/env";

/**
 * Every per-surface flag the redesign uses (DIAAT-547, D18), by the name the API
 * uses. A list of names for documentation and as a typo guard in tests; the
 * mechanism accepts any name. Each flag defaults off (`redesignDefault`). Three of them
 * are not pages: `decision_tab`, `transcript_export` and `template_versioning` need a
 * sign-off first.
 */
export const REDESIGN_FLAGS = [
  "redesign_shell",
  "redesign_front_door",
  "redesign_manage",
  "redesign_hearings",
  "redesign_today",
  "redesign_add_recording",
  "redesign_new_hearing",
  "hearing_workspace",
  "decision_tab",
  "transcript_export",
  "templates_redesign",
  "template_versioning",
] as const;

export type RedesignFlagName = (typeof REDESIGN_FLAGS)[number];

/**
 * The one redesign switch (DIAAT-547): the system flag `redesign`, the only redesign flag an
 * administrator sets. The API computes every other redesign flag from it and sends each in
 * `GET /api/flags`, so the web app follows what the API says. The deploy-time defaults below are
 * used only where the API's answer is missing (an older API, flags not loaded yet, unreadable, and
 * the screens shown before sign-in).
 */
export const REDESIGN_FLAG = "redesign";

/**
 * The nine page flags: each equals `redesign`, nothing else; the same nine as the API's
 * `REDESIGN_PAGES` (domain/feature_flags.py). They have no deploy-time default of their own.
 */
export const REDESIGN_PAGES: readonly string[] = [
  "redesign_shell",
  "redesign_front_door",
  "redesign_hearings",
  "redesign_today",
  "redesign_add_recording",
  "redesign_new_hearing",
  "redesign_manage",
  "hearing_workspace",
  "templates_redesign",
];

/**
 * The six flags that each need a sign-off first; the same six as the API's `SIGN_OFF_FLAGS`.
 * Each is on only when its own deploy-time default (`NEXT_PUBLIC_<NAME>`) is "true" AND the
 * redesign is on, so with the redesign off the pre-redesign app is complete. Ask about this hearing
 * (`hearing_assistant`) is not one of them: it is a setting of its own, with the redesign on or off.
 */
export const SIGN_OFF_FLAGS: readonly string[] = [
  "hearing_records",
  "union_roles",
  "hearing_draft_routes",
  "transcript_export",
  "decision_tab",
  "template_versioning",
];

/**
 * The deploy-time default of a flag, used until the runtime flags load and whenever they cannot be
 * read. `NEXT_PUBLIC_REDESIGN` is "true" (any case) for the redesign itself.
 *
 * - One of `REDESIGN_PAGES`: `NEXT_PUBLIC_REDESIGN` only (there is no per-page variable).
 * - One of `SIGN_OFF_FLAGS`: `NEXT_PUBLIC_<NAME>` AND `NEXT_PUBLIC_REDESIGN`.
 * - Any other name: `NEXT_PUBLIC_<NAME>`, off when unset or anything else.
 *
 * A value the API sends always wins over this (`resolveNamedFlag`).
 */
export function redesignDefault(name: string): boolean {
  const isTrue = (key: `NEXT_PUBLIC_${string}`) =>
    getEnv(key)?.toLowerCase() === "true";
  if (REDESIGN_PAGES.includes(name)) return isTrue("NEXT_PUBLIC_REDESIGN");
  if (SIGN_OFF_FLAGS.includes(name)) {
    return (
      isTrue(`NEXT_PUBLIC_${name.toUpperCase()}`) &&
      isTrue("NEXT_PUBLIC_REDESIGN")
    );
  }
  return isTrue(`NEXT_PUBLIC_${name.toUpperCase()}`);
}

/** The class on <html> that switches the redesign tokens on (shell-5). */
export const REDESIGN_ROOT_CLASS = "bn";

/** Set or remove `bn` on <html>. Safe to repeat; leaves every other class (next-themes') alone. */
export function setRedesignRootClass(on: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle(REDESIGN_ROOT_CLASS, on);
}

// DIAAT-564 M-13, D37: the readable name of a feature flag, for the Overview's flags tile
// (manageother-5) and the Feature flags page (manageother-13).
//
// The API returns only the key (`name`) and a description. The readable names are kept here, on
// the web side, so no API change is needed (BD-13); a key that is not in the map is shown as
// the key itself. A person owns the names (spec section 5, item 5): they come from the
// prototype (P:1384-1390) and the spec, and the product owner confirms them.
//
// Every flag the API lists has an entry (tests/unit/manage-flag-names.test.ts checks this against
// a pinned copy of the API's flag list, tests/fixtures/api-feature-flags.json). The API lists the
// older flags and `redesign`, the one redesign switch (DIAAT-547); the other 16 redesign flags
// follow it, are not listed and have no name here. A flag the API adds later needs an entry here,
// and the test says so. Keep it a plain map.

import { REDESIGN_FLAG } from "@/lib/flags/redesign-flags";

export const FLAG_NAMES: Readonly<Record<string, string>> = {
  // The one redesign switch (DIAAT-547); see lib/flags/redesign-flags.ts.
  redesign: "The redesign (all screens)",
  dictation_enabled: "Dictation",
  async_upload_preparation: "Background upload preparation",
  // The prototype adds "(up to 20 hours)"; that figure depends on the configured maximum, so
  // it is not copied (D39).
  long_recordings_enabled: "Long recordings",
  multi_day_hearings: "Multi-day hearings",
  feedback_reports: "Feedback",
  transcript_announcements: "Collapse court announcements",
};

/** What the redesign switch does, in plain words, for its row when the API sends no description. */
export const REDESIGN_DESCRIPTION =
  "Switches the whole app between the redesigned screens and the app as it was before the redesign. Nothing saved is deleted either way.";

/** What turning the redesign on or off asks, for the confirm. */
export const REDESIGN_CONFIRM_ON =
  "This changes the app for every user in every jurisdiction: everyone gets the redesigned screens.";
export const REDESIGN_CONFIRM_OFF =
  "This changes the app for every user in every jurisdiction: everyone gets the app as it was before the redesign. Nothing saved is deleted.";
const GENERIC_CONFIRM =
  "This changes BenchNotes for every user in every jurisdiction.";

/** The confirm's description for turning a flag to `next`. */
export function flagConfirmText(name: string, next: boolean): string {
  if (name !== REDESIGN_FLAG) return GENERIC_CONFIRM;
  return next ? REDESIGN_CONFIRM_ON : REDESIGN_CONFIRM_OFF;
}

/** The status line after a flag was changed, in words that are true now. */
export function flagChangeMessage(
  name: string,
  label: string,
  value: boolean
): string {
  if (name === REDESIGN_FLAG) {
    return value
      ? "The redesign is now on. Everyone gets the redesigned screens."
      : "The redesign is now off. Everyone gets the app as it was before; nothing saved was deleted.";
  }
  return `${label} is now ${value ? "on" : "off"}`;
}

/** Said on the Admin tab you are taken to after the redesign was turned off on the Manage page. */
export const REDESIGN_OFF_ARRIVAL =
  "The redesign is now off, so the Manage pages are not available. You are on the Feature flags tab of Admin, where the redesign switch is.";

/** Said on the Manage page you are taken to after the redesign was turned on in Admin. */
export const REDESIGN_ON_ARRIVAL =
  "The redesign is now on. You are on the Feature flags page of Manage, where the redesign switch is.";

/** Said on the Admin tab you are sent to from /manage/flags while the redesign is off. */
export const MANAGE_OFF_ARRIVAL =
  "The redesign is off, so the Manage pages are not available. This is the Feature flags tab of Admin, where the redesign switch is.";

/** The same, when the flags could not be read, so nobody knows whether it is off. */
export const MANAGE_UNKNOWN_ARRIVAL =
  "BenchNotes could not check whether the redesign is on, so the Manage pages are not available now. This is the Feature flags tab of Admin, where the redesign switch is.";

/** The readable name of a flag, or its key when there is none. */
export function flagLabel(key: string): string {
  return Object.hasOwn(FLAG_NAMES, key) ? FLAG_NAMES[key] : key;
}

/** The flags as the API lists them, as far as a dependency notice needs them. */
interface FlagState {
  name: string;
  value: boolean;
  requires?: string[];
  in_effect?: boolean;
}

/**
 * The inline notice for a flag that is on but does nothing, or null when it takes effect
 * (DIAAT-433, P:4264). It names the flags it waits for by their readable names; when the API
 * says it is not in effect but not what it requires, the notice says so without a name. An
 * older API sends neither field and gets no notice. Only a flag that is on gets one: that is
 * the live rule (an off flag has nothing to wait for).
 */
export function dependencyNote(
  flag: FlagState,
  flags: readonly FlagState[]
): string | null {
  if (!flag.value) return null;
  const off = (flag.requires ?? []).filter(
    (key) => !flags.some((other) => other.name === key && other.value)
  );
  if (off.length === 0) {
    return flag.in_effect === false
      ? "Has no effect: a flag it depends on is off."
      : null;
  }
  const names = off.map((key) => `“${flagLabel(key)}”`).join(" and ");
  return `Has no effect until ${names} ${off.length === 1 ? "is" : "are"} on.`;
}

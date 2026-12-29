import type { AdminJurisdiction } from "@/lib/admin-jurisdictions-api";
import type { JurisdictionStage } from "@/lib/jurisdiction-api";
import {
  type SettingsValues,
  settingsValuesOf,
} from "@/lib/manage/jurisdiction-settings";
import { STAGE_WORDS, stageOf } from "@/lib/manage/jurisdictions";

/**
 * What the Manage Jurisdiction Edit page needs to know (M-6, S-6.12; P:4152-4233): the form's
 * values, when they differ from what is stored, what is still missing before the jurisdiction
 * can go live, and when a save needs the "Move {CODE} to Test?" confirm. Pure functions, so the
 * page stays about layout and the rules can be tested without it.
 *
 * The rules themselves (a stage change out of Draft needs the jurisdiction to be ready, going
 * Live needs the service lead's sign-off, a stale `version` is refused) are the API's; this
 * only tells the person early.
 */

export interface EditValues extends SettingsValues {
  name: string;
  displayName: string;
  service: string;
  stage: JurisdictionStage;
  enabled: boolean;
  recordings: boolean;
  /**
   * The stored screen wording, by key. Not edited here any more (manageother-22: the three
   * settings replace the editor); it is carried so a save sends the old keys back unchanged.
   */
  wording: Record<string, string>;
  /** The service lead's sign-off, only used when going Live. */
  signOffName: string;
  signOffConfirmed: boolean;
}

/** The form's values as the stored jurisdiction has them. */
export function valuesOf(jurisdiction: AdminJurisdiction): EditValues {
  return {
    name: jurisdiction.name,
    displayName: jurisdiction.display_name ?? "",
    service: jurisdiction.service ?? "",
    // An API from before stages (DIAAT-345) lists none: everything it lists is live.
    stage: stageOf(jurisdiction),
    enabled: jurisdiction.enabled,
    recordings: jurisdiction.settings?.features?.hearing_recordings ?? false,
    wording: { ...(jurisdiction.settings?.wording ?? {}) },
    ...settingsValuesOf(jurisdiction),
    signOffName: "",
    signOffConfirmed: false,
  };
}

/** Whether anything differs. Key order does not matter, and blank wording is no wording. */
export function isDirty(current: EditValues, base: EditValues): boolean {
  const wording = (values: EditValues) =>
    Object.entries(values.wording)
      .filter(([, text]) => text.trim() !== "")
      .sort(([a], [b]) => a.localeCompare(b));
  return (
    JSON.stringify({ ...current, wording: wording(current) }) !==
    JSON.stringify({ ...base, wording: wording(base) })
  );
}

/** Going Live from another stage: the case that needs the service lead's sign-off (DIAAT-347). */
export function isGoingLive(
  stored: AdminJurisdiction,
  values: EditValues,
  staged: boolean
): boolean {
  return staged && values.stage === "live" && stageOf(stored) !== "live";
}

/**
 * Whether this save must name what a case reference is called (BD-22): only when it moves the
 * jurisdiction out of Draft, which is the API's own rule (`readiness_problems` applies only
 * then). A Draft may be saved with it blank, and a jurisdiction that is already Test or Live
 * is never forced out because a migrated value was left blank: that is a notice, not an error.
 */
export function mustNameCaseReference(
  stored: AdminJurisdiction,
  values: EditValues,
  staged: boolean
): boolean {
  return staged && stageOf(stored) === "draft" && values.stage !== "draft";
}

export function signOffComplete(values: EditValues): boolean {
  return values.signOffName.trim() !== "" && values.signOffConfirmed;
}

/**
 * A save that would take a jurisdiction that works today (Live and switched on) out of its
 * members' reach: back to Draft or Test, or switched off. It asks first (P:4201-4203).
 */
export function movesLiveDown(
  stored: AdminJurisdiction,
  values: EditValues
): boolean {
  return (
    stored.enabled &&
    stageOf(stored) === "live" &&
    (values.stage !== "live" || !values.enabled)
  );
}

export interface DownConfirm {
  title: string;
  body: string;
  confirm: string;
}

/** The words of that confirm. */
export function downConfirm(
  stored: AdminJurisdiction,
  values: EditValues
): DownConfirm {
  const code = stored.code;
  const who =
    values.enabled && values.stage === "test"
      ? "Only its administrators and test group"
      : "Only its administrators";
  const body = `${who} will see ${stored.name}. Its judges and legal text managers lose access straight away. Their work is kept.`;
  if (!values.enabled) {
    return {
      title: `Switch ${code} off?`,
      body,
      confirm: "Switch it off",
    };
  }
  const to = STAGE_WORDS[values.stage];
  return { title: `Move ${code} to ${to}?`, body, confirm: `Move to ${to}` };
}

const ADMINISTRATOR_PROBLEM = /\badmin/i;
const CASE_REFERENCE_PROBLEM = /case reference/i;

export type ChecklistKey = "administrator" | "caseReference" | "signOff";

export interface ChecklistItem {
  key: ChecklistKey;
  label: string;
  done: boolean;
}

/**
 * What the API still wants before this jurisdiction can leave Draft or go Live, as the
 * prototype's checklist (P:4155-4160): an administrator, what a case reference is called, and
 * (the service lead's sign-off).
 *
 * - The administrator item follows the API's own `problems` for the row (the page has no
 *   administrator count of its own; the Administrators block tells the page when it changes).
 * - The case reference item is done when the field has a value (what the person has typed
 *   counts: it goes in the same save). The field starts from the stored setting, else the old
 *   key it replaces.
 * - The sign-off item is done only when the jurisdiction is going Live and the sign-off is
 *   complete. Until Live is chosen it is not done: it is still needed.
 */
export function readinessChecklist(
  stored: AdminJurisdiction,
  values: EditValues,
  staged: boolean
): ChecklistItem[] {
  const problems = stored.problems ?? [];
  return [
    {
      key: "administrator",
      label: "At least one administrator",
      done: !problems.some((problem) => ADMINISTRATOR_PROBLEM.test(problem)),
    },
    {
      key: "caseReference",
      label: "What a case reference is called",
      done: values.caseReferenceName.trim() !== "",
    },
    {
      key: "signOff",
      label: "The service lead’s sign-off",
      done: isGoingLive(stored, values, staged) && signOffComplete(values),
    },
  ];
}

/**
 * The API's own words for what is missing that the checklist has no item for (the screen
 * wording the API still requires until manageother-23, for one). They are real blockers, so
 * they are listed as they are.
 */
export function otherProblems(stored: AdminJurisdiction): string[] {
  return (stored.problems ?? []).filter(
    (problem) =>
      !ADMINISTRATOR_PROBLEM.test(problem) &&
      !CASE_REFERENCE_PROBLEM.test(problem)
  );
}

/** The notice above the form for a jurisdiction that is not Live (nothing for one that is). */
export function stageNoticeWho(stage: JurisdictionStage): string | null {
  if (stage === "draft") return "Only its administrators can see it.";
  if (stage === "test") return "Its administrators and test group can see it.";
  return null;
}

/** The refusal of a save that is a stale `version`: 409, and not "already exists". */
export function isStaleVersion(error: unknown): boolean {
  const e = error as { status?: number; code?: string } | null;
  return e?.status === 409 && e.code !== "already_exists";
}

export const NOT_READY_CODE = "jurisdiction_not_ready";

export function conflictMessage(code: string): string {
  return `${code} was changed by someone else meanwhile; load it again`;
}

/** The success line after a save (status line and toast). */
export function savedMessage(code: string, stage: JurisdictionStage): string {
  return stage === "live" ? `${code} saved. It’s live.` : `${code} saved.`;
}

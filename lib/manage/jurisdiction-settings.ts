import type {
  AdminJurisdiction,
  JurisdictionSettingsData,
} from "@/lib/admin-jurisdictions-api";

/**
 * The settings fieldset of Manage > Jurisdictions > Add and Edit (M-8, S-6.12, D36; P:4066-4084,
 * P:4127): what a case reference is called, an example, and what to do if dictation stops.
 * Pure functions, so the pages stay about layout.
 *
 * Not here, on purpose: "Show party names in lists" and "Works in Welsh" with the two Welsh
 * fields (P:4075-4081). They need server-side redaction and a Welsh consumer (D11, D12, D36),
 * so they are neither shown nor sent: a toggle with nothing behind it gives false assurance.
 *
 * The three settings replace three of the old screen-wording keys, which stay stored and valid
 * until manageother-23 (a pod of the previous release still reads them). So a save sends the
 * old keys back unchanged, and the API mirror-writes each pair (BD-19b).
 */

export const CASE_REFERENCE_NAME_MAX = 40;
export const CASE_REFERENCE_EXAMPLE_MAX = 40;
export const DICTATION_GUIDANCE_MAX = 500;

/** The old keys the new settings replace. */
export const CASE_REFERENCE_WORDING_KEY = "records.column_title";
export const DICTATION_WORDING_KEY = "alerts.speech_lost_guidance";

export interface SettingsValues {
  caseReferenceName: string;
  caseReferenceExample: string;
  dictationStopGuidance: string;
}

export const EMPTY_SETTINGS: SettingsValues = {
  caseReferenceName: "",
  caseReferenceExample: "",
  dictationStopGuidance: "",
};

export type SettingsField = keyof SettingsValues;

/**
 * Whether the API knows the new settings: it says so by sending `resolved_settings` with every
 * row (BD-19g). An API from before would refuse or ignore the new keys, so the form then edits
 * the old wording keys the settings replace (the example has no old key and is not shown).
 */
export function settingsSupported(row: AdminJurisdiction): boolean {
  return row.resolved_settings !== undefined;
}

/** The list-level version of that, for Add, which has no row. Nothing to learn it from in an empty list: the older behaviour is kept (as `stagesSupported`). */
export function listSettingsSupported(
  list: readonly AdminJurisdiction[]
): boolean {
  return list.length > 0 && list.every(settingsSupported);
}

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

/**
 * The form's values for a stored jurisdiction: the new setting, else what the API resolved from
 * the old key it replaces (a migrated value), else that old key itself. Never a neutral default:
 * blank means the jurisdiction has not set it.
 */
export function settingsValuesOf(row: AdminJurisdiction): SettingsValues {
  const stored = row.settings ?? {};
  const wording = stored.wording ?? {};
  if (!settingsSupported(row)) {
    return {
      caseReferenceName: text(wording[CASE_REFERENCE_WORDING_KEY]),
      caseReferenceExample: "",
      dictationStopGuidance: text(wording[DICTATION_WORDING_KEY]),
    };
  }
  const resolved = row.resolved_settings ?? {};
  return {
    caseReferenceName:
      text(stored.case_reference?.name) ||
      text(resolved.case_reference_name) ||
      text(wording[CASE_REFERENCE_WORDING_KEY]),
    caseReferenceExample:
      text(stored.case_reference?.example) ||
      text(resolved.case_reference_example),
    dictationStopGuidance:
      text(stored.dictation_stop_guidance) ||
      text(resolved.dictation_stop_guidance) ||
      text(wording[DICTATION_WORDING_KEY]),
  };
}

export const CASE_REFERENCE_REQUIRED = "Enter what a case reference is called";

/**
 * True when the name field still holds a migrated old `records.column_title` that is too long
 * to be the new setting (the old key allowed 500 characters, the setting 40), and the person
 * has not touched it. It is a notice, not an error (BD-22-6): an unrelated edit must still
 * save, and the old key stays the source until the person shortens the name.
 */
export function isUnshortenedLegacyName(
  values: SettingsValues,
  baseName?: string
): boolean {
  const name = values.caseReferenceName.trim();
  return (
    baseName !== undefined &&
    name.length > CASE_REFERENCE_NAME_MAX &&
    name === baseName.trim()
  );
}

/**
 * What stops a save. The case reference name is required when `requireName` (Add; Edit when the
 * save moves the jurisdiction out of Draft); the lengths always (a migrated old value can be
 * longer than the new setting allows, and the API would refuse it), except a too-long migrated
 * name the person has not touched (`baseName` is the value the form opened with).
 */
export function validateSettings(
  values: SettingsValues,
  { requireName, baseName }: { requireName: boolean; baseName?: string }
): Partial<Record<SettingsField, string>> {
  const found: Partial<Record<SettingsField, string>> = {};
  const name = values.caseReferenceName.trim();
  if (!name) {
    if (requireName) found.caseReferenceName = CASE_REFERENCE_REQUIRED;
  } else if (
    name.length > CASE_REFERENCE_NAME_MAX &&
    !isUnshortenedLegacyName(values, baseName)
  ) {
    found.caseReferenceName = `What a case reference is called must be ${CASE_REFERENCE_NAME_MAX} characters or fewer`;
  }
  if (values.caseReferenceExample.trim().length > CASE_REFERENCE_EXAMPLE_MAX) {
    found.caseReferenceExample = `An example reference must be ${CASE_REFERENCE_EXAMPLE_MAX} characters or fewer`;
  }
  if (values.dictationStopGuidance.trim().length > DICTATION_GUIDANCE_MAX) {
    found.dictationStopGuidance = `What to do if dictation stops must be ${DICTATION_GUIDANCE_MAX} characters or fewer`;
  }
  return found;
}

/**
 * The settings a save sends (the `settings` body less the recordings switch).
 *
 * - `wording`: the stored old keys, unchanged (blank lines and keys the API no longer lists
 *   dropped, as the live editor did), so a pod of the previous release keeps working. The one
 *   exception is a cleared setting: its old key is left out, or the API (which treats a blank
 *   new setting beside an unchanged old key as no change) would keep showing the old value.
 * - the new settings, trimmed; blank clears (BD-19c).
 * - for an API that does not know them, the same values go in the old keys instead and no new
 *   key is sent.
 *
 * - an untouched migrated name that is too long for the new setting (`baseName`) is not sent as
 *   the new setting (the API would refuse it with a 422): the new name goes as blank, as stored,
 *   and the old key, sent back unchanged, stays the source.
 *
 * `knownKeys` is the API's key list; without one (Add) nothing is filtered.
 */
export function settingsToSend(
  values: SettingsValues,
  wording: Record<string, string>,
  supported: boolean,
  knownKeys?: Record<string, string>,
  baseName?: string
): Pick<
  JurisdictionSettingsData,
  "wording" | "case_reference" | "dictation_stop_guidance"
> {
  const keep = Object.fromEntries(
    Object.entries(wording).filter(
      ([key, line]) => (!knownKeys || key in knownKeys) && line.trim()
    )
  );
  const name = values.caseReferenceName.trim();
  const guidance = values.dictationStopGuidance.trim();
  const pairs: [string, string][] = [
    [CASE_REFERENCE_WORDING_KEY, name],
    [DICTATION_WORDING_KEY, guidance],
  ];
  if (supported) {
    const legacyName = isUnshortenedLegacyName(values, baseName);
    for (const [key, value] of pairs) {
      if (!value && !(legacyName && key === CASE_REFERENCE_WORDING_KEY)) {
        delete keep[key];
      }
    }
    return {
      wording: keep,
      case_reference: {
        name: legacyName ? "" : name,
        example: values.caseReferenceExample.trim(),
      },
      dictation_stop_guidance: guidance,
    };
  }
  for (const [key, value] of pairs) {
    if (value) keep[key] = value;
    else delete keep[key];
  }
  return { wording: keep };
}

/**
 * The old wording keys the API still requires before a jurisdiction leaves Draft, other than
 * `records.column_title` (that one is the case reference name above). Until manageother-23
 * removes them they can only be set here (BD-22-10). The API's own list is
 * `REQUIRED_WORDING_KEYS` in `domain/jurisdictions.py`.
 */
export const STILL_REQUIRED_WORDING_KEYS = [
  "home.intro",
  "help.subtitle",
  "records.column_type",
  "autosave.record_name",
] as const;
/** Required too, but only where the jurisdiction uses hearing recordings. */
export const RECORDINGS_WORDING_KEY = "nav.recordings";

/** The keys to offer for editing: those the API lists, with `nav.recordings` only when recordings are on. */
export function requiredWordingKeys(
  knownKeys: Record<string, string>,
  recordings: boolean
): string[] {
  return [
    ...STILL_REQUIRED_WORDING_KEYS,
    ...(recordings ? [RECORDINGS_WORDING_KEY] : []),
  ].filter((key) => key in knownKeys);
}

import type { AdminJurisdiction } from "@/lib/admin-jurisdictions-api";
import type { JurisdictionStage } from "@/lib/jurisdiction-api";

/**
 * What the Manage Jurisdictions list and Add pages need to know about a jurisdiction
 * (M-6, S-6.12; P:4087-4151). Pure functions, so the pages stay about layout.
 */

/** The words of each stage, in the list's "Who sees it" column and in the notices. */
export const STAGE_WORDS: Record<JurisdictionStage, string> = {
  draft: "Draft",
  test: "Test",
  live: "Live",
};

/** Draws the badge: a neutral Draft, a blue Test, a green Live. The word is always shown. */
export const STAGE_VARIANT: Record<
  JurisdictionStage,
  "neutral" | "blue" | "green"
> = {
  draft: "neutral",
  test: "blue",
  live: "green",
};

/**
 * The stage of a row. An API from before stages (DIAAT-345) sends none, and everything it
 * lists is live for its members, as the live panel treats it.
 */
export function stageOf(jurisdiction: AdminJurisdiction): JurisdictionStage {
  return jurisdiction.stage ?? "live";
}

/**
 * Whether the API reports stages. It does once every row it lists has one; with no rows
 * there is nothing to learn it from, so the older behaviour is kept (the live panel's rule).
 * Without stages the web sends no stage, display name or service: an older API would ignore
 * them, or refuse them, and a "draft" would not be one.
 */
export function stagesSupported(list: readonly AdminJurisdiction[]): boolean {
  return list.length > 0 && list.every((row) => row.stage !== undefined);
}

/**
 * What a case reference is called in this jurisdiction, from the settings the admin list
 * already returns: the new setting `case_reference.name`, else the old screen wording
 * `records.column_title`, else "". A local helper that manageother-21's
 * `lib/jurisdiction-settings.ts` replaces; this unit does not wait for the API unit
 * (manageother-19 adds the new key, until then only the old one is there).
 */
export function caseReferenceNameOf(jurisdiction: AdminJurisdiction): string {
  const settings = jurisdiction.settings as
    | {
        case_reference?: { name?: unknown } | null;
        wording?: Record<string, unknown>;
      }
    | undefined;
  const fromNew = settings?.case_reference?.name;
  if (typeof fromNew === "string" && fromNew.trim()) return fromNew.trim();
  const fromOld = settings?.wording?.["records.column_title"];
  if (typeof fromOld === "string" && fromOld.trim()) return fromOld.trim();
  return "";
}

/** The line under the name: "{display name} · {service}", whichever of the two there is. */
export function nameDetail(jurisdiction: AdminJurisdiction): string {
  return [jurisdiction.display_name, jurisdiction.service]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

/** A code is 2 to 16 letters or digits (the API also requires `isalnum` and at most 16). */
export const CODE_PATTERN = /^[A-Z0-9]{2,16}$/;

export interface NewJurisdictionValues {
  code: string;
  name: string;
}

export type NewJurisdictionField = "code" | "name";

/**
 * The Add form's checks (AC-X7). The code and name are the only required fields here (the
 * case reference name joins them with manageother-22). The code is checked against the list
 * the page loaded; the API's 409 "already exists" is the authority and is mapped to the code
 * field by the page. The API does not check names, so the name check is only this one.
 */
export function validateNewJurisdiction(
  values: NewJurisdictionValues,
  existing: readonly AdminJurisdiction[]
): Partial<Record<NewJurisdictionField, string>> {
  const errors: Partial<Record<NewJurisdictionField, string>> = {};
  const code = values.code.trim().toUpperCase();
  const name = values.name.trim();
  if (!code) {
    errors.code = "Enter a code";
  } else if (!CODE_PATTERN.test(code)) {
    errors.code = "The code must be 2 to 16 letters or numbers, with no spaces";
  } else {
    const taken = existing.find((row) => row.code.toUpperCase() === code);
    if (taken) errors.code = `${code} is already used by ${taken.name}`;
  }
  if (!name) {
    errors.name = "Enter a name";
  } else if (
    existing.some((row) => row.name.trim().toLowerCase() === name.toLowerCase())
  ) {
    errors.name = "Another jurisdiction already has that name";
  }
  return errors;
}

/** The message a newly added jurisdiction opens with (status line and toast). */
export function addedMessage(code: string): string {
  return `${code} added as a Draft. Appoint its administrators next.`;
}

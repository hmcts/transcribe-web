import type { CurrentJurisdiction } from "@/lib/jurisdiction-api";
import { WORDING_DEFAULTS } from "@/lib/jurisdiction-wording";

/**
 * The four settings that replace the 16 screen-wording keys (DIAAT-564, D36), as the
 * screens read them. This unit holds the two that ship now; party names and Welsh are
 * not here (D11, D12) until they work.
 *
 * One read side for every screen: the API's resolved setting, else the old wording key
 * it replaces (a page newer than its API), else a neutral default. Never another
 * jurisdiction's wording. Screens call these helpers and do not read
 * `wording("records.column_title")` or `wording("alerts.speech_lost_guidance")` any more.
 */

/** What `GET /jurisdictions/current` returns as `settings`: each value is the new setting
 * if set, else what the old wording key says, else blank (the dual-read is the API's). */
export interface JurisdictionSettingsResolved {
  case_reference_name?: string;
  case_reference_example?: string;
  dictation_stop_guidance?: string;
}

/** What a jurisdiction that sets nothing shows. */
export const DEFAULT_CASE_REFERENCE_NAME = "Case reference";

/** The settings of the jurisdiction the user works in, with the defaults applied. */
export interface JurisdictionSettingsView {
  caseReferenceName: string;
  /** Blank when the jurisdiction gives none: the screen shows no example. */
  caseReferenceExample: string;
  dictationStopGuidance: string;
}

/** The part of the jurisdiction context these helpers need. */
export interface JurisdictionSettingsSource {
  current: Pick<CurrentJurisdiction, "wording" | "settings"> | null;
}

const filled = (value: string | undefined): string => value?.trim() ?? "";

/** What a case reference is called ("Appeal number"): the setting, else the old
 * `records.column_title`, else "Case reference". */
export function caseReferenceName(ctx: JurisdictionSettingsSource): string {
  return (
    filled(ctx.current?.settings?.case_reference_name) ||
    filled(ctx.current?.wording?.["records.column_title"]) ||
    DEFAULT_CASE_REFERENCE_NAME
  );
}

/** An example case reference for a hint; "" when there is none (it has no old key). */
export function caseReferenceExample(ctx: JurisdictionSettingsSource): string {
  return filled(ctx.current?.settings?.case_reference_example);
}

/** What judges are told when the speech connection is lost: the setting, else the old
 * `alerts.speech_lost_guidance`, else the neutral guidance. */
export function dictationStopGuidance(ctx: JurisdictionSettingsSource): string {
  return (
    filled(ctx.current?.settings?.dictation_stop_guidance) ||
    filled(ctx.current?.wording?.["alerts.speech_lost_guidance"]) ||
    WORDING_DEFAULTS["alerts.speech_lost_guidance"]
  );
}

export function jurisdictionSettings(
  ctx: JurisdictionSettingsSource
): JurisdictionSettingsView {
  return {
    caseReferenceName: caseReferenceName(ctx),
    caseReferenceExample: caseReferenceExample(ctx),
    dictationStopGuidance: dictationStopGuidance(ctx),
  };
}

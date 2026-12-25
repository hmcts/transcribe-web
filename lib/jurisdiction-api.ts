import type { JurisdictionSettingsResolved } from "@/lib/jurisdiction-settings";
import type { Wording } from "@/lib/jurisdiction-wording";

/** DIAAT-345: draft (only its admins see it), test (its test group too) or live
 * (every member). Absent from an API before stages: live. */
export type JurisdictionStage = "draft" | "test" | "live";

/** Said beside a jurisdiction not yet live for everyone, so its admins and testers
 * know; null for a live one. */
export function stageNote(stage: JurisdictionStage | undefined): string | null {
  if (stage === "draft") return "Draft";
  if (stage === "test") return "Test";
  return null;
}

/**
 * The material of the jurisdiction the user is working in (see
 * lib/access/api.ts, fetchCurrentJurisdiction). Who the user is, and in which
 * jurisdiction, comes from `GET /api/me/permissions` (DIAAT-373).
 */
export interface CurrentJurisdiction {
  code: string;
  name: string;
  /** Retired with the IAC decision template: always null, or absent. */
  template?: null;
  features: { hearing_recordings: boolean };
  wording: Wording;
  /** The four settings, resolved by the API (D36). Absent from an API from before:
   * the helpers in lib/jurisdiction-settings.ts then read `wording`. */
  settings?: JurisdictionSettingsResolved;
}

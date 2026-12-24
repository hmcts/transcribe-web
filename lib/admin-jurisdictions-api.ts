import { AdminApiError } from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";
import type { JurisdictionStage } from "@/lib/jurisdiction-api";
import type { JurisdictionSettingsResolved } from "@/lib/jurisdiction-settings";
import type { SignOff } from "@/lib/sign-off";

/**
 * /api/admin/jurisdictions (transcribe-api, DIAAT-356): behind `jurisdictions.manage`
 * (and `jurisdiction.create` to add one). Who administers a jurisdiction is not
 * here: that is a role assignment (lib/admin-users-api.ts). The auto-enrol flag and
 * the old judge/admin member endpoints are gone (DIAAT-373).
 */

export interface JurisdictionSettingsData {
  wording?: Record<string, string>;
  features?: { hearing_recordings?: boolean };
  /** The four settings (D36): what a case reference is called (max 40) and an example (max 40). */
  case_reference?: { name?: string; example?: string };
  /** What to do if dictation stops (max 500). */
  dictation_stop_guidance?: string;
}

export interface AdminJurisdiction {
  code: string;
  name: string;
  /** What users see, e.g. "Employment Tribunals (ET)"; null: the name (DIAAT-345). */
  display_name?: string | null;
  /** The service it is for, where that applies. */
  service?: string | null;
  stage?: JurisdictionStage;
  /** The service lead's sign-off it went live with (DIAAT-347); null while not live. */
  sign_off?: SignOff | null;
  /** What stops it being switched on (out of draft), in plain words. */
  problems?: string[];
  enabled: boolean;
  settings: JurisdictionSettingsData;
  /** The settings as the screens read them: the new setting, else the old wording key it
   * replaces (D36). Absent from an API from before. */
  resolved_settings?: JurisdictionSettingsResolved;
  member_count: number;
  /** Sent back with a save: a change made meanwhile is refused (409), not undone. */
  version: string;
}

export const STAGES: { value: JurisdictionStage; label: string }[] = [
  { value: "draft", label: "Draft: only its administrators see it" },
  { value: "test", label: "Test: its administrators and test group see it" },
  { value: "live", label: "Live: everyone with a role there sees it" },
];

/** apiClient returns a refusal as `error` (the API's reason); throw it with its
 * status and `detail.code`, for the panel to show in words that fit the code. */
async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const response = await apiClient.request<T>(endpoint, options);
  if (response.error) {
    throw new AdminApiError(
      response.error,
      response.status,
      response.code,
      response.problems
    );
  }
  return response.data as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function fetchAdminJurisdictions(): Promise<AdminJurisdiction[]> {
  return request("/admin/jurisdictions", { cache: "no-store" });
}

/** The screen text a jurisdiction can set, with what each is for. */
export async function fetchWordingKeys(): Promise<Record<string, string>> {
  return (await request<{ keys: Record<string, string> }>("/admin/jurisdictions/wording-keys")).keys;
}

/** Create or update; flags left undefined are unchanged. `version`: the one edited,
 * "" for a new jurisdiction (refused if the code exists). Moving it out of draft is
 * refused, with what is missing, until it is ready; making it live, without the service
 * lead's `sign_off` (DIAAT-347). */
export function saveJurisdiction(
  code: string,
  body: {
    name: string;
    display_name?: string;
    service?: string;
    settings: JurisdictionSettingsData;
    enabled?: boolean;
    stage?: JurisdictionStage;
    sign_off?: { service_lead: string; confirmed: true };
    version: string;
  }
): Promise<AdminJurisdiction> {
  return request(`/admin/jurisdictions/${encodeURIComponent(code)}`, json("PUT", body));
}

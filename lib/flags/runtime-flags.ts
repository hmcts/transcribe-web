import { apiClient } from "@/lib/api-client";
import {
  REDESIGN_FLAG,
  REDESIGN_PAGES,
  redesignDefault,
  SIGN_OFF_FLAGS,
} from "@/lib/flags/redesign-flags";

/**
 * Runtime feature flags (DIAAT-392). `GET /api/flags` answers any signed-in user,
 * with or without a working context, with the flags the screens need:
 * `{"dictation_enabled": bool, "max_recording_seconds": int}`. A system
 * administrator changes the flags in Admin; the change applies with no redeploy.
 *
 * DIAAT-408: `max_recording_seconds` is the longest recording the API accepts
 * now (4 hours, or its MAX_AUDIO_DURATION_SECONDS while both recording flags
 * are on), for the upload page's hint. An API from before it sends none: the
 * page then says 4 hours, as it always did.
 *
 * DIAAT-428: `multi_day_hearings` says whether a Judge can add recordings of
 * further days to a hearing, delete one day and change a day's date. An API
 * from before it sends none: off.
 *
 * DIAAT-458: `transcript_announcements` says whether the API recognises
 * automated announcements in a hearing transcript, so a section can be marked
 * as one. An API from before it sends none: off.
 *
 * DIAAT-461: `feedback_reports` says whether a signed-in user can report a
 * problem, or send feedback, from inside BenchNotes. An API from before it
 * sends none: off.
 *
 * DIAAT-564: `redesign_manage` says whether the redesigned Manage area is shown at
 * /manage and /admin goes there. An API from before it sends none: off.
 *
 * DIAAT-556, 558, 561: `hearing_workspace` says whether the hearing workspace (the
 * `/hearing/<id>` pages) replaces the old hearing and record pages, `decision_tab` whether
 * the workspace has a Decision tab, and `transcript_export` whether a transcript can be
 * exported from it. An API from before them sends none: off (the legacy pages).
 *
 * DIAAT-531, 532: `hearing_assistant` says whether a judge can ask about a hearing. A setting of
 * its own (Admin > Feature flags), not part of the redesign. An API from before it sends none: off,
 * and it is read from the API only: there is no `NEXT_PUBLIC_HEARING_ASSISTANT` deploy default (see
 * `hearingAssistant` in providers/runtime-flags.tsx). The API refuses every question while it is off.
 *
 * DIAAT-563 (D18, D32): `templates_redesign` says whether the redesigned Templates pages in
 * Admin replace the Templates tab editor, and `template_versioning` whether changing a Live
 * template makes a new version in draft. The API sends them raw: `template_versioning` does
 * nothing unless `templates_redesign` is on too, and the web app applies that (the
 * `templateVersioning` value of providers/runtime-flags.tsx does). An API from before them
 * sends none, and a newer API's extra keys are ignored: off.
 *
 * DIAAT-547 (D18): every other boolean the API sends is kept in `named`, so a per-surface
 * flag (`redesign_shell`, ...) is readable without a change to this parser (see
 * lib/flags/redesign-flags.ts and `useRedesignFlag` in providers/runtime-flags.tsx).
 *
 * The deploy-time value (`NEXT_PUBLIC_DICTATION_ENABLED`, see
 * `isDictationEnabled` in lib/environment.ts) stays as the default: it is what
 * the app uses until the flags have loaded, and whenever they cannot be read
 * (the API unreachable, a refusal, an answer that is not the promised shape).
 * The flag is for switching dictation off or on, and failing to read it never
 * changes what the deployment said.
 */
export interface RuntimeFlags {
  dictation_enabled: boolean;
  max_recording_seconds?: number;
  multi_day_hearings?: boolean;
  transcript_announcements?: boolean;
  feedback_reports?: boolean;
  redesign_manage?: boolean;
  hearing_workspace?: boolean;
  decision_tab?: boolean;
  transcript_export?: boolean;
  hearing_assistant?: boolean;
  templates_redesign?: boolean;
  template_versioning?: boolean;
  /**
   * DIAAT-547: every key of the body whose value is a boolean (including the typed ones
   * above), by the name the API uses. Any other value is left out. Empty is valid.
   * `parseRuntimeFlags` always sets it; it is optional in the type so a literal built
   * by hand (a test, another area's code) need not repeat it.
   */
  named?: Record<string, boolean>;
}

/** The body of `GET /api/flags` if it is the promised shape, else null. */
export function parseRuntimeFlags(body: unknown): RuntimeFlags | null {
  if (
    body &&
    typeof body === "object" &&
    typeof (body as { dictation_enabled?: unknown }).dictation_enabled ===
      "boolean"
  ) {
    const seconds = (body as { max_recording_seconds?: unknown })
      .max_recording_seconds;
    const multiDay = (body as { multi_day_hearings?: unknown })
      .multi_day_hearings;
    const announcements = (body as { transcript_announcements?: unknown })
      .transcript_announcements;
    const feedback = (body as { feedback_reports?: unknown }).feedback_reports;
    const redesignManage = (body as { redesign_manage?: unknown })
      .redesign_manage;
    const hearingWorkspace = (body as { hearing_workspace?: unknown })
      .hearing_workspace;
    const decisionTab = (body as { decision_tab?: unknown }).decision_tab;
    const transcriptExport = (body as { transcript_export?: unknown })
      .transcript_export;
    const hearingAssistant = (body as { hearing_assistant?: unknown })
      .hearing_assistant;
    const templatesRedesign = (body as { templates_redesign?: unknown })
      .templates_redesign;
    const templateVersioning = (body as { template_versioning?: unknown })
      .template_versioning;
    // Object.fromEntries defines own properties, so a key such as "__proto__" cannot
    // change the object's prototype.
    const named = Object.fromEntries(
      Object.entries(body as Record<string, unknown>).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === "boolean"
      )
    );
    return {
      dictation_enabled: (body as RuntimeFlags).dictation_enabled,
      ...(typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
        ? { max_recording_seconds: seconds }
        : {}),
      ...(typeof multiDay === "boolean"
        ? { multi_day_hearings: multiDay }
        : {}),
      ...(typeof announcements === "boolean"
        ? { transcript_announcements: announcements }
        : {}),
      ...(typeof feedback === "boolean" ? { feedback_reports: feedback } : {}),
      ...(typeof redesignManage === "boolean"
        ? { redesign_manage: redesignManage }
        : {}),
      ...(typeof hearingWorkspace === "boolean"
        ? { hearing_workspace: hearingWorkspace }
        : {}),
      ...(typeof decisionTab === "boolean"
        ? { decision_tab: decisionTab }
        : {}),
      ...(typeof transcriptExport === "boolean"
        ? { transcript_export: transcriptExport }
        : {}),
      ...(typeof hearingAssistant === "boolean"
        ? { hearing_assistant: hearingAssistant }
        : {}),
      ...(typeof templatesRedesign === "boolean"
        ? { templates_redesign: templatesRedesign }
        : {}),
      ...(typeof templateVersioning === "boolean"
        ? { template_versioning: templateVersioning }
        : {}),
      named,
    };
  }
  return null;
}

/** The flags from the API, or null when they cannot be read. */
export async function fetchRuntimeFlags(): Promise<RuntimeFlags | null> {
  const response = await apiClient.request<unknown>("/flags", {
    method: "GET",
    cache: "no-store",
  });
  if (response.error) return null;
  return parseRuntimeFlags(response.data);
}

/** The flag if it was read, else the deploy-time default. */
export function resolveDictationEnabled(
  flags: RuntimeFlags | null | undefined,
  deployDefault: boolean
): boolean {
  return flags ? flags.dictation_enabled : deployDefault;
}

/**
 * A named flag as the API says, else the deploy-time default (lib/flags/redesign-flags.ts).
 * `flags` is null or undefined until the flags have been read, and when they cannot be.
 */
export function resolveNamedFlag(
  flags: Pick<RuntimeFlags, "named"> | null | undefined,
  name: string
): boolean {
  return flags?.named?.[name] ?? redesignDefault(name);
}

/**
 * The named flags as they read after an administrator has saved the redesign switch as `value`, over what
 * the API still says (DIAAT-547): `redesign` and the nine page flags read `value`; with `value` false every
 * sign-off flag reads false too (they need the redesign), and with true they keep what the API said, or
 * the deploy default. It works on no flags at all (`{}`, before a read has succeeded), so a saved value
 * counts then too. Nothing else changes.
 */
export function pinRedesignNamed(
  named: Record<string, boolean>,
  value: boolean
): Record<string, boolean> {
  const next: Record<string, boolean> = { ...named, [REDESIGN_FLAG]: value };
  for (const name of REDESIGN_PAGES) next[name] = value;
  if (!value) for (const name of SIGN_OFF_FLAGS) next[name] = false;
  return next;
}

/** What the upload page says when the API has not told it (an older API, flags not loaded yet). */
export const DEFAULT_MAX_RECORDING_SECONDS = 4 * 60 * 60;

/** The longest recording, in seconds, as the API said, else 4 hours. */
export function resolveMaxRecordingSeconds(
  flags: RuntimeFlags | null | undefined
): number {
  return flags?.max_recording_seconds ?? DEFAULT_MAX_RECORDING_SECONDS;
}

/** A length of recording for the user: "4 hours", "8 hours", "3 hours 30 minutes". */
export function describeRecordingLimit(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];
  if (hours) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (minutes || !hours)
    parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  return parts.join(" ");
}

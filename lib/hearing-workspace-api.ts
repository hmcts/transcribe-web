import type { SectionedTranscript } from "@/components/audio/dictation/types";
import {
  authHeaders,
  LIVE_DRAFT_CONTENT_TYPE,
  LIVE_DRAFT_SAVE_TIMEOUT_MS,
  type LiveDraftApiResponse,
  liveDraftFetch,
  untilAborted,
} from "@/lib/live-draft-api";
import {
  classifyLiveDraftStatus,
  LiveDraftError,
} from "@/lib/live-draft-errors";
import type { DraftFormData } from "@/lib/record-draft";

// DIAAT-554, D30, DIAAT-558, DIAAT-559: a hearing's own copy of the dictation draft, kept by
// `/api/hearing-records/{id}/workspace` (backend-16): the transcript, and the form data (the notes,
// the template and its answers). It has the live draft's shape, so the web's draft serialiser
// (`lib/record-draft.ts`) is unchanged, and it has none of its 24-hour limit.
//
// It fails as the live draft does: every failure is a classified `LiveDraftError`, so the autosave's
// retry, the alerts and the jurisdiction-switch hold work on it unchanged (DIAAT-296). A save that
// names the revision it started from is refused (409) when another window has saved since; the store
// (`lib/workspace/draft-store.ts`) then puts the two together, so neither undoes the other.
//
// The API answers 404 `hearing_records_off` for the read and the write while its `hearing_records`
// flag is off, and holds that flag off in production until the retention rule (D38) is agreed.

const workspacePath = (hearingId: string) =>
  `/api/hearing-records/${encodeURIComponent(hearingId)}/workspace`;

/** The hearing's saved work, and which save of it this is. */
export interface HearingWorkspace extends LiveDraftApiResponse {
  revision?: number;
}

/** True for a save refused because another window has saved this hearing since `baseRevision`. */
export const isWorkspaceChanged = (error: unknown): boolean =>
  error instanceof LiveDraftError && error.status === 409;

/** What the API's 404 says: this hearing has no saved notes or answers yet, or this call is switched off. */
async function refusalCode(response: Response): Promise<string | undefined> {
  const body = await response.json().catch(() => null);
  const code = body?.detail?.code;
  return typeof code === "string" ? code : undefined;
}

/**
 * The hearing's saved work, or null when it has none yet (the API's `no_workspace`). Every other
 * failure stays distinguishable from "nothing saved": reporting that for a 401, or for the switch
 * being off, is how a judge loses notes that exist (DIAAT-296).
 */
export async function getHearingWorkspace(
  hearingId: string,
  timeoutMs: number = LIVE_DRAFT_SAVE_TIMEOUT_MS
): Promise<HearingWorkspace | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = await untilAborted(
      authHeaders(),
      controller.signal,
      "fetch"
    );
    const response = await liveDraftFetch(
      workspacePath(hearingId),
      { headers, signal: controller.signal, cache: "no-store" },
      "fetch"
    );
    if (response.status === 404) {
      if ((await refusalCode(response)) === "no_workspace") return null;
      throw new LiveDraftError(
        "server",
        "Failed to fetch hearing workspace: 404",
        404
      );
    }
    if (!response.ok) {
      throw new LiveDraftError(
        classifyLiveDraftStatus(
          response.status,
          response.headers.get("content-type")
        ),
        `Failed to fetch hearing workspace: ${response.status}`,
        response.status
      );
    }
    const body = (await untilAborted(
      response.json() as Promise<{
        transcript: SectionedTranscript;
        form_data: DraftFormData;
        saved_at: string;
        revision?: number;
      }>,
      controller.signal,
      "fetch"
    )) as HearingWorkspace;
    return {
      transcript: body.transcript,
      form_data: body.form_data,
      saved_at: body.saved_at,
      revision: body.revision,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Save the hearing's work (creates it the first time) and give its revision. With a `baseRevision` nothing
 * is written if another window has saved since. The body is octet-stream, as the live draft's (the WAF).
 */
export async function putHearingWorkspace(
  hearingId: string,
  transcript: SectionedTranscript,
  formData: DraftFormData,
  baseRevision?: number,
  timeoutMs: number = LIVE_DRAFT_SAVE_TIMEOUT_MS
): Promise<number | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = await untilAborted(authHeaders(), controller.signal);
    const response = await liveDraftFetch(
      workspacePath(hearingId),
      {
        method: "PUT",
        headers: { "Content-Type": LIVE_DRAFT_CONTENT_TYPE, ...headers },
        body: JSON.stringify({
          transcript,
          form_data: formData,
          base_revision: baseRevision,
        }),
        signal: controller.signal,
      },
      "save"
    );
    if (!response.ok) {
      throw new LiveDraftError(
        classifyLiveDraftStatus(
          response.status,
          response.headers.get("content-type")
        ),
        `Failed to save hearing workspace: ${response.status}`,
        response.status
      );
    }
    // Saved, whatever comes of reading the answer: without a revision the next save names none.
    const saved = await untilAborted(response.json(), controller.signal).catch(
      () => null
    );
    return typeof saved?.revision === "number" ? saved.revision : undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** The judge's own "clear" of the hearing's saved work (idempotent: nothing saved is 204 too). */
export async function deleteHearingWorkspace(hearingId: string): Promise<void> {
  const headers = await authHeaders();
  const response = await liveDraftFetch(
    workspacePath(hearingId),
    { method: "DELETE", headers },
    "delete"
  );
  if (!response.ok && response.status !== 404) {
    throw new LiveDraftError(
      classifyLiveDraftStatus(
        response.status,
        response.headers.get("content-type")
      ),
      `Failed to delete hearing workspace: ${response.status}`,
      response.status
    );
  }
}

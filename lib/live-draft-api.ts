import type { SectionedTranscript } from "@/components/audio/dictation/types";
import { getAuthToken } from "@/lib/auth-utils";
import { jurisdictionHeaders } from "@/lib/jurisdiction-session";
import {
  classifyLiveDraftStatus,
  LiveDraftError,
} from "@/lib/live-draft-errors";
import type { DraftFormData } from "@/lib/record-draft";

export interface LiveDraftApiResponse {
  transcript: SectionedTranscript;
  form_data: DraftFormData;
  saved_at: string; // ISO datetime from backend
}

/**
 * The draft's JSON body is sent as application/octet-stream: Front Door's WAF
 * blocks the judge's free text (the notes are HTML, and a dictated "select ...
 * from" reads as SQL), but does not inspect this type. Caddy sets it back to
 * application/json for the API inside the cluster (Caddyfile, @live_draft),
 * as for the submission (lib/dictation-submission.ts).
 */
export const LIVE_DRAFT_CONTENT_TYPE = "application/octet-stream";

export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAuthToken();
  // DIAAT-322: each jurisdiction has its own draft; this tab's is the one meant.
  return {
    ...(token && { Authorization: `Bearer ${token}` }),
    ...jurisdictionHeaders(),
  };
}

/**
 * Run a live-draft request, turning every failure into a classified
 * `LiveDraftError`.
 *
 * DIAAT-296: callers used to see either a generic `Error` carrying a status in
 * a string or a bare `TypeError` from a rejected `fetch`, and had no way to
 * tell "you have been signed out" from "the network dropped". They need to,
 * because those two need different words and a different next action. The
 * original rejection is kept as `cause` so nothing is lost for debugging.
 */
export async function liveDraftFetch(
  input: string,
  init: RequestInit,
  action: string
): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (error) {
    throw new LiveDraftError(
      "network",
      init.signal?.aborted
        ? `Failed to ${action} live draft: no response in time`
        : `Failed to ${action} live draft: network request did not complete`,
      undefined,
      { cause: error }
    );
  }
}

/**
 * How long a save may take before it is abandoned and treated as failed.
 * Without a deadline a stalled connection holds the single in-flight save
 * forever: later saves only queue behind it, and no warning or retry runs.
 */
export const LIVE_DRAFT_SAVE_TIMEOUT_MS = 15_000;

/** Reject when `signal` aborts, so a step that cannot be aborted still ends. */
export function untilAborted<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  action = "save"
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () =>
      reject(
        new LiveDraftError(
          "network",
          `Failed to ${action} live draft: no response in time`
        )
      );
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", onAbort);
    });
  });
}

/**
 * The user's draft in this tab's jurisdiction, or null when there is none.
 * DIAAT-414: the record page saves nothing until this answers, so it has a
 * deadline (as a save does) and a stalled lookup fails as a network error.
 */
export async function getLiveDraft(
  timeoutMs: number = LIVE_DRAFT_SAVE_TIMEOUT_MS
): Promise<LiveDraftApiResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = await untilAborted(
      authHeaders(),
      controller.signal,
      "fetch"
    );
    const res = await liveDraftFetch(
      "/api/live-draft",
      { headers, signal: controller.signal },
      "fetch"
    );
    // 404 is the one non-error miss: the user genuinely has no draft. Every
    // other failure must stay distinguishable from it (DIAAT-296) â€” reporting
    // "no draft found" for a 401 is how a judge loses a transcript that exists.
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new LiveDraftError(
        classifyLiveDraftStatus(res.status, res.headers.get("content-type")),
        `Failed to fetch live draft: ${res.status}`,
        res.status
      );
    }
    return await untilAborted(
      res.json() as Promise<LiveDraftApiResponse>,
      controller.signal,
      "fetch"
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function putLiveDraft(
  transcript: SectionedTranscript,
  formData: DraftFormData,
  timeoutMs: number = LIVE_DRAFT_SAVE_TIMEOUT_MS
): Promise<void> {
  // The deadline covers the token lookup too, which can also stall.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = await untilAborted(authHeaders(), controller.signal);
    const res = await liveDraftFetch(
      "/api/live-draft",
      {
        method: "PUT",
        headers: { "Content-Type": LIVE_DRAFT_CONTENT_TYPE, ...headers },
        body: JSON.stringify({ transcript, form_data: formData }),
        signal: controller.signal,
      },
      "save"
    );
    if (!res.ok) {
      throw new LiveDraftError(
        classifyLiveDraftStatus(res.status, res.headers.get("content-type")),
        `Failed to save live draft: ${res.status}`,
        res.status
      );
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteLiveDraft(): Promise<void> {
  const headers = await authHeaders();
  const res = await liveDraftFetch(
    "/api/live-draft",
    { method: "DELETE", headers },
    "delete"
  );
  if (!res.ok && res.status !== 404) {
    throw new LiveDraftError(
      classifyLiveDraftStatus(res.status, res.headers.get("content-type")),
      `Failed to delete live draft: ${res.status}`,
      res.status
    );
  }
}

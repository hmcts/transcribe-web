/**
 * One watcher on `fetch` for the API's 403 and 409 refusals that are about who the
 * user is rather than about one screen (DIAAT-373). Calls reach the API from many
 * places (the shared client, live-draft saves, downloads, uploads), so a watcher
 * here sees them all, and the providers decide what each refusal means for the
 * whole app instead of every caller having to remember to look.
 *
 * | code               | status | meaning                                                    |
 * |--------------------|--------|------------------------------------------------------------|
 * | `context_changed`  | 409    | another tab switched context: this tab is stale             |
 * | `context_required` | 403    | the session has no context (a role was removed): choose one |
 * | `user_deactivated` | 403    | the account was deactivated since sign-in                   |
 * | `dictation_disabled` | 403  | dictation was switched off: read the flag again             |
 * | `feedback_reports_disabled` | 403 | reports from inside BenchNotes were switched off: read the flags again |
 * | `hearing_assistant_disabled` | 403 | Ask about this hearing was switched off: read the flags again |
 * | `translation_disabled` | 403 | Live translation was switched off: read the flags again |
 * | `session_ended`    | 401    | the session has ended (DIAAT-565a): reported for any 401 from the API, whatever its own code |
 */

export const CONTEXT_CHANGED = "context_changed";
export const CONTEXT_REQUIRED = "context_required";
export const USER_DEACTIVATED = "user_deactivated";
export const DICTATION_DISABLED = "dictation_disabled";
export const FEEDBACK_REPORTS_DISABLED = "feedback_reports_disabled";
/**
 * Not one of the API's codes: the watcher's name for "the API answered 401" (DIAAT-565a). A 401's
 * own `detail.code` (`not_authenticated`, `invalid_token`, ...) says why; every one of them means the
 * session cannot be used, so the listeners get this one code for all.
 */
export const SESSION_ENDED = "session_ended";
export const HEARING_ASSISTANT_DISABLED = "hearing_assistant_disabled";
export const TRANSLATION_DISABLED = "translation_disabled";

/** The refusal's machine-readable code, from `{code}` or `{detail: {code}}`. */
export function refusalCodeIn(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const top = (body as { code?: unknown }).code;
  if (typeof top === "string" && top) return top;
  const detail = (body as { detail?: unknown }).detail;
  if (detail && typeof detail === "object") {
    const nested = (detail as { code?: unknown }).code;
    if (typeof nested === "string" && nested) return nested;
  }
  return undefined;
}

export type RefusalListener = (code: string, status: number) => void;

const listeners = new Set<RefusalListener>();
let installed: { original: typeof fetch; watching: typeof fetch } | null = null;

function notify(status: number, body: unknown): void {
  const code = refusalCodeIn(body);
  if (code) for (const listener of [...listeners]) listener(code, status);
}

/**
 * Tell the listeners about a refusal that did not come through `fetch`: an upload sent with
 * `XMLHttpRequest` (for its progress events) is invisible to the fetch watcher, so its failure
 * handler passes the finished request here. Only 403 and 409 with a `detail.code` count, as above.
 */
export function reportXhrRefusal(xhr: XMLHttpRequest): void {
  if (xhr.status !== 403 && xhr.status !== 409) return;
  try {
    notify(xhr.status, JSON.parse(xhr.responseText));
  } catch {
    // Not JSON (a storage service's XML error, say), or not readable as text: nothing to say.
  }
}

/**
 * An `<audio>` element loads its source natively, so a refusal of that request (409 `context_changed`
 * after another tab switched, 403 `user_deactivated`) never passes through `fetch` and the watcher below
 * cannot see it: the element only says it failed. Ask again with `fetch` for the first byte, so
 * the refusal, if that is what it was, reaches the listeners. The answer is not used otherwise.
 */
export async function probeForRefusal(url: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const response = await window.fetch(url, {
      headers: { Range: "bytes=0-0" },
      cache: "no-store",
    });
    // Not read: only the status and code matter, and the watcher has read a copy of a refusal.
    await response.body?.cancel().catch(() => undefined);
  } catch {
    // The network is down: nothing to learn.
  }
}

/** The path of the address a `fetch` call is for, or null if it cannot be read. */
function pathOf(input: Parameters<typeof fetch>[0]): string | null {
  try {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    // A path on this origin needs no base; anything else is an absolute address.
    return raw.startsWith("/") && !raw.startsWith("//")
      ? new URL(raw, "https://same.origin").pathname
      : new URL(raw).pathname;
  } catch {
    return null;
  }
}

/**
 * Only a call to the API says anything about the session: a 401 from some other service
 * (a storage account, a third party) is not this app's sign-in. The shared client calls the
 * API at `<origin>/api/...` (deployed, or the local dev proxy) or `<api host>/api/...`.
 */
function isApiCall(input: Parameters<typeof fetch>[0]): boolean {
  return pathOf(input)?.startsWith("/api/") ?? false;
}

function install(): void {
  if (installed || typeof window === "undefined") return;
  const original = window.fetch;
  const watching: typeof fetch = async (...args) => {
    const response = await original.apply(window, args);
    if (response.status === 401 && isApiCall(args[0])) {
      // Nothing to read: every 401 from the API means the same to the page.
      for (const listener of [...listeners]) listener(SESSION_ENDED, 401);
    } else if (response.status === 403 || response.status === 409) {
      const status = response.status;
      response
        .clone()
        .json()
        .then((body) => notify(status, body))
        .catch(() => undefined);
    }
    return response;
  };
  window.fetch = watching;
  installed = { original, watching };
}

function uninstall(): void {
  if (!installed || listeners.size > 0) return;
  // Someone wrapped fetch after us: leave their wrapper in place.
  if (window.fetch === installed.watching) window.fetch = installed.original;
  installed = null;
}

/**
 * Call `listener(code, status)` for every 403 or 409 response that carries a
 * `detail.code`, and `listener(SESSION_ENDED, 401)` for every 401 from the API. Returns the function that removes the listener; fetch is put back
 * when the last one goes.
 */
export function watchRefusals(listener: RefusalListener): () => void {
  if (typeof window === "undefined") return () => undefined;
  listeners.add(listener);
  install();
  return () => {
    listeners.delete(listener);
    uninstall();
  };
}

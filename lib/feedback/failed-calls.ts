/**
 * The last few calls to BenchNotes' own `/api/` routes that failed in this tab
 * (DIAAT-461), for a report's technical details. Each keeps only the method,
 * the route with every part that is not a plain word written as `:id` (an id,
 * or whatever was typed into the address, such as a case reference), the
 * status (null when no answer came at all), the request id and when: never the
 * query, a body or an error's text. Held in memory only while the flag is on
 * (something watches), and sent only in a report the judge chooses to send.
 * The API then keeps only the words of its own routes.
 *
 * The request id is the one the API answered with (the `X-Request-Id` header,
 * or `request_id` in its error body). After a failure at the edge (the
 * gateway's own error page, or a lost connection) there is none, so the id
 * the browser sent with the call is kept instead (DIAAT-460's upload
 * reference).
 */

export const MAX_FAILED_CALLS = 5;

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type FailedCallMethod = (typeof METHODS)[number];

export interface FailedCall {
  method: FailedCallMethod;
  route: string;
  status: number | null;
  request_id: string | null;
  at: string;
}

const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;
// A plain word as sent (`live-draft`, `v1`): ids and case references have digits or capitals.
const ROUTE_WORD = /^(?:[a-z]+(?:[-_][a-z]+)*|v[0-9]+)$/;
// As long a route as the API takes.
const MAX_ROUTE_LENGTH = 100;
const SENT_ID_HEADERS = ["x-request-id", "x-upload-reference"];
// A report's own send, and the telemetry relay, are not what went wrong for the judge.
const IGNORED_ROUTES = new Set(["/api/feedback", "/api/telemetry"]);
// Answers the app takes as normal: no live draft to restore, or none left to delete.
const NORMAL_ANSWERS = new Set([
  "GET /api/live-draft 404",
  "DELETE /api/live-draft 404",
]);

let calls: FailedCall[] = [];
let watchers = 0;

function apiPath(url: string): string | null {
  if (typeof window === "undefined") return null;
  let parsed: URL;
  try {
    parsed = new URL(url, window.location.href);
  } catch {
    return null;
  }
  if (parsed.origin !== window.location.origin) return null;
  return parsed.pathname.startsWith("/api/") ? parsed.pathname : null;
}

function routeOf(path: string): string {
  return path
    .split("/")
    .map((part) => (part === "" || ROUTE_WORD.test(part) ? part : ":id"))
    .join("/")
    .slice(0, MAX_ROUTE_LENGTH);
}

function isMethod(method: string): method is FailedCallMethod {
  return (METHODS as readonly string[]).includes(method);
}

/**
 * Keep a call that failed: a status of 400 or more, or none (no answer). Any
 * other call, a route outside `/api/` or another site's, an answer the app
 * takes as normal, or any call while nothing watches, is ignored.
 */
export function recordFailedCall(call: {
  method: string;
  url: string;
  status: number | null;
  requestId?: string | null;
  at?: Date;
}): void {
  if (watchers === 0) return;
  const method = call.method.toUpperCase();
  if (!isMethod(method)) return;
  const status =
    call.status !== null &&
    Number.isInteger(call.status) &&
    call.status >= 100 &&
    call.status <= 599
      ? call.status
      : null;
  if (call.status !== null && (status === null || status < 400)) return;
  const path = apiPath(call.url);
  if (path === null) return;
  const route = routeOf(path);
  if (IGNORED_ROUTES.has(route)) return;
  if (NORMAL_ANSWERS.has(`${method} ${route} ${status}`)) return;
  const requestId =
    call.requestId && REQUEST_ID.test(call.requestId) ? call.requestId : null;
  // A failure is kept once its error body has been read, which can be after newer ones.
  calls = [
    {
      method,
      route,
      status,
      request_id: requestId,
      at: (call.at ?? new Date()).toISOString(),
    },
    ...calls,
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, MAX_FAILED_CALLS);
}

/** The failed calls kept, newest first. */
export function recentFailedCalls(): FailedCall[] {
  return calls.map((call) => ({ ...call }));
}

export function clearFailedCalls(): void {
  calls = [];
}

function sentRequestId(
  input: RequestInfo | URL,
  init: RequestInit | undefined
): string | null {
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined)
  );
  for (const name of SENT_ID_HEADERS) {
    const value = headers.get(name);
    if (value) return value;
  }
  return null;
}

async function answeredRequestId(response: Response): Promise<string | null> {
  const header = response.headers.get("X-Request-Id");
  if (header) return header;
  try {
    const body: unknown = await response.clone().json();
    const id =
      body && typeof body === "object"
        ? (body as { request_id?: unknown }).request_id
        : undefined;
    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null;
  }
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

let installed: {
  original: typeof fetch;
  watching: typeof fetch;
  stop: () => void;
} | null = null;

function install(): void {
  if (installed) return;
  const original = window.fetch;
  let active = true;
  const watching: typeof fetch = async (input, init) => {
    if (!active) return original.call(window, input, init);
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");
    const url =
      input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;
    let response: Response;
    try {
      response = await original.call(window, input, init);
    } catch (error) {
      if (!isAbort(error)) {
        recordFailedCall({
          method,
          url,
          status: null,
          requestId: sentRequestId(input, init),
        });
      }
      throw error;
    }
    if (response.status >= 400) {
      const at = new Date();
      void answeredRequestId(response).then((answered) =>
        recordFailedCall({
          method,
          url,
          status: response.status,
          requestId: answered ?? sentRequestId(input, init),
          at,
        })
      );
    }
    return response;
  };
  window.fetch = watching;
  installed = {
    original,
    watching,
    stop: () => {
      active = false;
    },
  };
}

function uninstall(): void {
  if (!installed) return;
  installed.stop();
  // Someone wrapped fetch after us: theirs stays, with ours inside it passing
  // calls through, so that watching again never records a failure twice.
  if (window.fetch === installed.watching) window.fetch = installed.original;
  installed = null;
  calls = [];
}

/**
 * Keep the failed `fetch` calls from now on. Returns the function that stops;
 * fetch is put back, and the calls kept are dropped, when the last watcher
 * stops.
 */
export function watchFailedCalls(): () => void {
  if (typeof window === "undefined") return () => undefined;
  watchers += 1;
  install();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    watchers -= 1;
    if (watchers === 0) uninstall();
  };
}

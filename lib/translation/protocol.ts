export const TRANSLATION_SUBPROTOCOL = "benchnotes.translation.v1";

export const CLOSE_BAD_TICKET = 4401;
export const CLOSE_FLAG_OFF = 4403;

export type ServerStatusState =
  | "listening"
  | "paused"
  | "no_audio"
  | "translation_slow"
  | "error";

export type ServerMessage =
  | { type: "ready"; language: string; speechInput: boolean }
  | {
      type: "partial";
      id: string;
      detectedLanguage: string;
      source: string;
      translation: string;
    }
  | {
      type: "final";
      id: string;
      detectedLanguage: string;
      source: string;
      translation: string;
      offsetMs?: number;
      durationMs?: number;
    }
  | { type: "status"; state: ServerStatusState; message?: string }
  | { type: "ended" };

export type ClientControl = { type: "pause" | "resume" | "end" };

const STATUS_STATES: readonly string[] = [
  "listening",
  "paused",
  "no_audio",
  "translation_slow",
  "error",
];

const str = (value: unknown): value is string => typeof value === "string";

/** A text frame from the service, or null when it is not one of the contract's messages. */
export function parseServerMessage(data: unknown): ServerMessage | null {
  if (!str(data)) return null;
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== "object") return null;
    body = parsed;
  } catch {
    return null;
  }
  switch (body.type) {
    case "ready":
      return str(body.language)
        ? {
            type: "ready",
            language: body.language,
            speechInput: body.speechInput !== false,
          }
        : null;
    case "partial":
    case "final": {
      if (!str(body.id) || !str(body.detectedLanguage)) return null;
      const base = {
        id: body.id,
        detectedLanguage: body.detectedLanguage,
        source: str(body.source) ? body.source : "",
        translation: str(body.translation) ? body.translation : "",
      };
      if (body.type === "partial") return { type: "partial", ...base };
      return {
        type: "final",
        ...base,
        ...(typeof body.offsetMs === "number"
          ? { offsetMs: body.offsetMs }
          : {}),
        ...(typeof body.durationMs === "number"
          ? { durationMs: body.durationMs }
          : {}),
      };
    }
    case "status":
      return str(body.state) && STATUS_STATES.includes(body.state)
        ? {
            type: "status",
            state: body.state as ServerStatusState,
            ...(str(body.message) ? { message: body.message } : {}),
          }
        : null;
    case "ended":
      return { type: "ended" };
    default:
      return null;
  }
}

/**
 * The WebSocket address: `override` (NEXT_PUBLIC_TRANSLATION_WS_URL, local
 * development against the service on its own port), else this origin with
 * the path the API returned, which Caddy proxies to the service.
 */
export function translationSocketUrl(
  websocketPath: string,
  location: Pick<Location, "protocol" | "host">,
  override?: string
): string {
  if (override) return override;
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  const path = websocketPath.startsWith("/")
    ? websocketPath
    : `/${websocketPath}`;
  return `${scheme}//${location.host}${path}`;
}

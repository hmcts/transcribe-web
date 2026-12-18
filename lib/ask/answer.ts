import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";

/**
 * Ask about this hearing (DIAAT-531): a question to the page's own route,
 * which streams the API's answer through as newline-delimited JSON: pieces of
 * text that cite numbered passages ([3]), then the passages cited, then done;
 * or an error in place of the sources. An answer can be tagged before its text
 * (DIAAT-535), and one that cites nothing is replaced, text and all.
 */

/** A passage an answer cites: `n` is the number the answer cites it by. */
export interface AskSource {
  n: number;
  dayId: string;
  /** The day as the page names it ("Day 2"), or "" from an API that doesn't say. */
  day: string;
  segmentId: string;
  startTime: number;
  speaker: string;
  text: string;
  /** Whether it still has a word the transcription wasn't sure of (DIAAT-534). */
  checkWords: boolean;
}

/** What an answer is (DIAAT-535): for the judge to decide, outside this hearing, or not found in it. */
export type AskTag = "for_you_to_decide" | "outside_this_hearing" | "not_found";

/** How the panel names each, above the answer. */
export const TAG_LABELS: Record<AskTag, string> = {
  for_you_to_decide: "For you to decide",
  outside_this_hearing: "Outside this hearing",
  not_found: "Not found",
};

const TAGS: readonly string[] = [
  "for_you_to_decide",
  "outside_this_hearing",
  "not_found",
] satisfies AskTag[];

export type AskEvent =
  | { type: "text"; text: string }
  | { type: "tag"; tag: AskTag }
  | { type: "replace"; text: string }
  | { type: "sources"; sources: AskSource[] }
  | { type: "done" }
  | { type: "error"; message: string };

export const COULD_NOT_FINISH = "The answer couldn't be finished. Try again.";
export const NOT_ASKED = "Your question couldn't be asked. Try again.";
export const SIGNED_OUT = "You've been signed out. Sign in again to ask.";

export class AskRefusal extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "AskRefusal";
    this.status = status;
    this.code = code;
  }
}

export async function* askAbout(
  hearingId: string,
  question: string,
  signal: AbortSignal
): AsyncGenerator<AskEvent> {
  const response = await recordingFetch(
    apiPath(`/api/hearings/${encodeURIComponent(hearingId)}/ask`),
    {
      method: "POST",
      // As the route expects it: Front Door's WAF reads a JSON body.
      headers: { "Content-Type": "application/octet-stream" },
      body: JSON.stringify({ question }),
      signal,
    }
  );
  if (!response.ok || !response.body) {
    throw await refusalOf(response);
  }
  yield* eventsOf(response.body);
}

async function refusalOf(response: Response): Promise<AskRefusal> {
  if (response.status === 401) return new AskRefusal(SIGNED_OUT, 401);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const said = body && typeof body === "object" ? body : {};
  const error = (said as { error?: unknown }).error;
  const code = (said as { code?: unknown }).code;
  return new AskRefusal(
    response.ok || typeof error !== "string" ? NOT_ASKED : error,
    response.status,
    typeof code === "string" ? code : undefined
  );
}

/**
 * The events in an answer's body. One that ends without "done" or an error,
 * or says something that isn't an event, ends with COULD_NOT_FINISH: it isn't
 * a whole answer. An event of a type this page doesn't know is passed over.
 */
export async function* eventsOf(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<AskEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let unread = "";
  try {
    for (;;) {
      const read = await reader.read();
      unread += read.done
        ? decoder.decode()
        : decoder.decode(read.value, { stream: true });
      const lines = unread.split("\n");
      unread = read.done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        if (line.trim() === "") continue;
        const event = eventIn(line);
        if (event === null) {
          yield { type: "error", message: COULD_NOT_FINISH };
          return;
        }
        if (event === undefined) continue;
        yield event;
        if (event.type === "done" || event.type === "error") return;
      }
      if (read.done) break;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  yield { type: "error", message: COULD_NOT_FINISH };
}

/** The event `line` gives: undefined for one of a type unknown here, null for anything else. */
function eventIn(line: string): AskEvent | null | undefined {
  let said: unknown;
  try {
    said = JSON.parse(line);
  } catch {
    return null;
  }
  if (!said || typeof said !== "object") return null;
  const event = said as Record<string, unknown>;
  switch (event.type) {
    case "text":
      return typeof event.text === "string"
        ? { type: "text", text: event.text }
        : null;
    case "tag":
      if (typeof event.tag !== "string") return null;
      return TAGS.includes(event.tag)
        ? { type: "tag", tag: event.tag as AskTag }
        : undefined;
    case "replace":
      return typeof event.text === "string"
        ? { type: "replace", text: event.text }
        : null;
    case "sources": {
      if (!Array.isArray(event.sources)) return null;
      const sources = event.sources.map(sourceIn);
      return sources.every((source) => source !== null)
        ? {
            type: "sources",
            sources: sources.filter(
              (source): source is AskSource => source !== undefined
            ),
          }
        : null;
    }
    case "done":
      return { type: "done" };
    case "error":
      return typeof event.message === "string"
        ? { type: "error", message: event.message }
        : null;
    default:
      return typeof event.type === "string" ? undefined : null;
  }
}

/** A cited passage: undefined for one of a kind this page can't show, null if it isn't one. */
function sourceIn(said: unknown): AskSource | null | undefined {
  if (!said || typeof said !== "object") return null;
  const source = said as Record<string, unknown>;
  if (source.kind !== undefined && source.kind !== "segment") return undefined;
  const { n, day_id, segment_id, start_time, speaker, text } = source;
  if (
    typeof n !== "number" ||
    typeof day_id !== "string" ||
    typeof segment_id !== "string" ||
    typeof start_time !== "number" ||
    typeof speaker !== "string" ||
    typeof text !== "string"
  ) {
    return null;
  }
  return {
    n,
    dayId: day_id,
    day: typeof source.day === "string" ? source.day : "",
    segmentId: segment_id,
    startTime: start_time,
    speaker,
    text,
    checkWords: source.check_words === true,
  };
}

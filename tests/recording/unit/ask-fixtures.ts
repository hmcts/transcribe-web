import { vi } from "vitest";

/** A cited passage as the API sends it. */
export function apiSource(
  n: number,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    n,
    kind: "segment",
    day_id: "day-1",
    segment_id: `day-1-s${n}`,
    start_time: 3,
    speaker: "Speaker 1",
    text: `Passage ${n}.`,
    ...overrides,
  };
}

export function ndjson(events: readonly object[]): string {
  return events.map((event) => `${JSON.stringify(event)}\n`).join("");
}

/** A whole answer: its text in pieces, then its sources, then done. */
export function answerResponse(
  text: readonly string[],
  sources: readonly object[] = []
): Response {
  return new Response(
    ndjson([
      ...text.map((piece) => ({ type: "text", text: piece })),
      { type: "sources", sources },
      { type: "done" },
    ]),
    { status: 200, headers: { "Content-Type": "application/x-ndjson" } }
  );
}

/** An answer that comes as the test says it, a line at a time, as the API streams one. */
export function answerAsItComes() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancelled = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(given) {
      controller = given;
    },
    cancel: cancelled,
  });
  return {
    response: new Response(body, { status: 200 }),
    cancelled,
    say(event: object) {
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    },
    end() {
      controller.close();
    },
  };
}

/**
 * window.matchMedia, which jsdom lacks, answering each query as the test sets
 * it, and telling the page when that changes.
 */
export function fakeMediaQueries(initial: Record<string, boolean> = {}) {
  const matches = new Map(Object.entries(initial));
  const listeners = new Map<string, Set<() => void>>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return matches.get(query) ?? false;
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => {
      if (!listeners.has(query)) listeners.set(query, new Set());
      listeners.get(query)?.add(listener);
    },
    removeEventListener: (_: string, listener: () => void) => {
      listeners.get(query)?.delete(listener);
    },
  }));
  return {
    set(query: string, value: boolean) {
      matches.set(query, value);
      for (const listener of [...(listeners.get(query) ?? [])]) listener();
    },
  };
}

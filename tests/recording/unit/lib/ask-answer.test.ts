import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AskRefusal,
  askAbout,
  COULD_NOT_FINISH,
  eventsOf,
  NOT_ASKED,
  SIGNED_OUT,
} from "@/lib/ask/answer";
import { setTabContext } from "@/lib/jurisdiction-session";
import { answerResponse, apiSource, ndjson } from "../ask-fixtures";

// DIAAT-533: the browser asks the page's own route, and reads the answer it
// streams back event by event.

const HEARING = "3f1d2c4b-0000-4000-8000-000000000001";

async function eventsFrom(body: ReadableStream<Uint8Array>) {
  const events = [];
  for await (const event of eventsOf(body)) events.push(event);
  return events;
}

/** A body of these chunks: ended, or else left open, as a stream that goes on. */
function bodyOf(
  chunks: readonly (string | Uint8Array)[],
  { cancel = vi.fn(), ended = true } = {}
) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(
          typeof chunk === "string" ? encoder.encode(chunk) : chunk
        );
      }
      if (ended) controller.close();
    },
    cancel,
  });
}

async function refusalFor(response: Response): Promise<AskRefusal> {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  const answer = askAbout(HEARING, "When?", new AbortController().signal);
  const failed = await answer.next().then(
    () => null,
    (err: unknown) => err
  );
  expect(failed).toBeInstanceOf(AskRefusal);
  return failed as AskRefusal;
}

beforeEach(() => window.sessionStorage.clear());
afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("asking about a hearing", () => {
  it("asks the page's route, naming the tab's jurisdiction, and gives the answer's events in order", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        answerResponse(
          ["The lorry arrived ", "at six [1]."],
          [
            apiSource(1, { day: "Day 2", check_words: true }),
            apiSource(4, { segment_id: "s4", start_time: 893.5 }),
          ]
        )
      );
    vi.stubGlobal("fetch", fetchMock);
    setTabContext({ jurisdiction: "ET", role: "Judge" });
    const controller = new AbortController();

    const events = [];
    for await (const event of askAbout(HEARING, "When?", controller.signal)) {
      events.push(event);
    }

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/hearings/${HEARING}/ask`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "Content-Type": "application/octet-stream",
      "X-Jurisdiction": "ET",
      "X-Role": "Judge",
    });
    expect(JSON.parse(init.body)).toEqual({ question: "When?" });
    expect(init.signal).toBe(controller.signal);
    expect(events).toEqual([
      { type: "text", text: "The lorry arrived " },
      { type: "text", text: "at six [1]." },
      {
        type: "sources",
        sources: [
          {
            n: 1,
            dayId: "day-1",
            day: "Day 2",
            segmentId: "day-1-s1",
            startTime: 3,
            speaker: "Speaker 1",
            text: "Passage 1.",
            checkWords: true,
          },
          {
            n: 4,
            dayId: "day-1",
            day: "",
            segmentId: "s4",
            startTime: 893.5,
            speaker: "Speaker 1",
            text: "Passage 4.",
            checkWords: false,
          },
        ],
      },
      { type: "done" },
    ]);
  });

  it("puts the hearing's id in the path as one part of it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(answerResponse(["Yes."]));
    vi.stubGlobal("fetch", fetchMock);

    await askAbout("a/b?c", "When?", new AbortController().signal).next();

    expect(fetchMock.mock.calls[0][0]).toBe("/api/hearings/a%2Fb%3Fc/ask");
  });

  it("gives the route's own words, and its code, when it refuses the question", async () => {
    const refusal = await refusalFor(
      Response.json(
        {
          error: "Ask about this hearing is switched off.",
          code: "hearing_assistant_disabled",
        },
        { status: 403 }
      )
    );

    expect(refusal.message).toBe("Ask about this hearing is switched off.");
    expect(refusal.status).toBe(403);
    expect(refusal.code).toBe("hearing_assistant_disabled");
  });

  it("says the judge has been signed out on a 401, whatever the route said", async () => {
    const refusal = await refusalFor(
      Response.json({ error: "Not signed in" }, { status: 401 })
    );

    expect(refusal.message).toBe(SIGNED_OUT);
    expect(refusal.status).toBe(401);
  });

  it.each([
    [
      "a page that isn't JSON",
      () => new Response("<html>Bad gateway</html>", { status: 502 }),
    ],
    ["JSON with no words for it", () => Response.json({}, { status: 500 })],
    [
      "words that aren't text",
      () => Response.json({ error: 42, code: 7 }, { status: 400 }),
    ],
    ["an answer with no body", () => new Response(null, { status: 200 })],
  ])("says the question couldn't be asked for %s", async (_, response) => {
    const refusal = await refusalFor(response());

    expect(refusal.message).toBe(NOT_ASKED);
    expect(refusal.code).toBeUndefined();
  });
});

describe("reading an answer", () => {
  it("reads events however the stream is cut, through the middle of a character included", async () => {
    const pound = String.fromCodePoint(0xa3);
    const bytes = new TextEncoder().encode(
      ndjson([
        { type: "text", text: `It cost ${pound}40 [1].` },
        { type: "sources", sources: [apiSource(1)] },
        { type: "done" },
      ])
    );
    const oneByteAtATime = Array.from(bytes, (byte) => Uint8Array.of(byte));

    const events = await eventsFrom(bodyOf(oneByteAtATime));

    expect(events[0]).toEqual({
      type: "text",
      text: `It cost ${pound}40 [1].`,
    });
    expect(events.map((event) => event.type)).toEqual([
      "text",
      "sources",
      "done",
    ]);
  });

  it("reads a last line that has no newline after it", async () => {
    const events = await eventsFrom(
      bodyOf([`${JSON.stringify({ type: "error", message: "Too long." })}`])
    );

    expect(events).toEqual([{ type: "error", message: "Too long." }]);
  });

  it("passes over blank lines, and events and sources of a kind it doesn't know", async () => {
    const events = await eventsFrom(
      bodyOf([
        "\n  \n",
        ndjson([
          { type: "usage", tokens: 12 },
          { type: "text", text: "Yes [1]." },
          {
            type: "sources",
            sources: [apiSource(1), apiSource(2, { kind: "note" })],
          },
          { type: "done" },
        ]),
      ])
    );

    expect(events).toEqual([
      { type: "text", text: "Yes [1]." },
      {
        type: "sources",
        sources: [expect.objectContaining({ n: 1, segmentId: "day-1-s1" })],
      },
      { type: "done" },
    ]);
  });

  it("reads what an answer is, and the text to show in place of it, and passes over a tag it doesn't know", async () => {
    const events = await eventsFrom(
      bodyOf([
        ndjson([
          { type: "tag", tag: "for_you_to_decide" },
          { type: "tag", tag: "outside_this_hearing" },
          { type: "tag", tag: "for_later" },
          { type: "text", text: "It's for you." },
          { type: "tag", tag: "not_found" },
          { type: "replace", text: "Not here." },
          { type: "done" },
        ]),
      ])
    );

    expect(events).toEqual([
      { type: "tag", tag: "for_you_to_decide" },
      { type: "tag", tag: "outside_this_hearing" },
      { type: "text", text: "It's for you." },
      { type: "tag", tag: "not_found" },
      { type: "replace", text: "Not here." },
      { type: "done" },
    ]);
  });

  it("ends with the API's words when the answer fails", async () => {
    const events = await eventsFrom(
      bodyOf([
        ndjson([
          { type: "text", text: "The lorry" },
          { type: "error", message: "The answer was too long to finish." },
          { type: "text", text: "never read" },
        ]),
      ])
    );

    expect(events).toEqual([
      { type: "text", text: "The lorry" },
      { type: "error", message: "The answer was too long to finish." },
    ]);
  });

  it("stops at done, and stops reading a body that goes on", async () => {
    const cancel = vi.fn();
    const events = await eventsFrom(
      bodyOf(
        [ndjson([{ type: "done" }, { type: "text", text: "never read" }])],
        {
          cancel,
          ended: false,
        }
      )
    );

    expect(events).toEqual([{ type: "done" }]);
    expect(cancel).toHaveBeenCalled();
  });

  it("ends as an answer that couldn't be finished when the stream ends before it's complete", async () => {
    const events = await eventsFrom(
      bodyOf([ndjson([{ type: "text", text: "The lorry arrived" }])])
    );

    expect(events).toEqual([
      { type: "text", text: "The lorry arrived" },
      { type: "error", message: COULD_NOT_FINISH },
    ]);
  });

  it.each([
    ["a line that isn't JSON", "The lorry arrived\n"],
    ["JSON that isn't an object", "3\n"],
    ["an object with no type", '{"text": "Yes"}\n'],
    ["text that isn't text", '{"type": "text", "text": 3}\n'],
    ["sources that aren't a list", '{"type": "sources", "sources": {}}\n'],
    ["a source that isn't an object", '{"type": "sources", "sources": [3]}\n'],
    [
      "a source without its time",
      `${JSON.stringify({ type: "sources", sources: [apiSource(1, { start_time: "3" })] })}\n`,
    ],
    ["an error without its words", '{"type": "error"}\n'],
    ["a tag that isn't text", '{"type": "tag", "tag": 3}\n'],
    ["a replacement without its text", '{"type": "replace"}\n'],
  ])("ends as an answer that couldn't be finished at %s", async (_, line) => {
    const events = await eventsFrom(
      bodyOf([
        ndjson([{ type: "text", text: "Yes" }]),
        line,
        ndjson([{ type: "done" }]),
      ])
    );

    expect(events).toEqual([
      { type: "text", text: "Yes" },
      { type: "error", message: COULD_NOT_FINISH },
    ]);
  });
});

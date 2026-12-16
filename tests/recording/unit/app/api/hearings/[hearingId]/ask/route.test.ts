import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-531: Ask about this hearing, streamed through from the API.

const { mockAskAboutHearing, MockBackendApiError } = vi.hoisted(() => {
  class MockBackendApiError extends Error {
    status: number;
    code?: string;
    requestId?: string;
    constructor(message: string, status: number, code?: string) {
      super(message);
      this.name = "BackendApiError";
      this.status = status;
      this.code = code;
      this.requestId = "req-1";
    }
  }
  return { mockAskAboutHearing: vi.fn(), MockBackendApiError };
});

vi.mock("@/lib/recording/api-client", () => ({
  askAboutHearing: mockAskAboutHearing,
  BackendApiError: MockBackendApiError,
}));

const HEARING_ID = "11111111-1111-4111-8111-111111111111";
const QUESTION = "What did the appellant say about the lorry?";
const NOT_ASKED = "Your question couldn't be asked. Try again.";
const NO_QUESTION = "Enter a question of 500 characters or fewer";
const ANSWER = [
  '{"type":"text","text":"They spoke [1]."}\n',
  '{"type":"sources","sources":[]}\n',
  '{"type":"done"}\n',
];

const context = (hearingId = HEARING_ID) => ({
  params: Promise.resolve({ hearingId }),
});

function post(body: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost/api/hearings/${HEARING_ID}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", ...headers },
    body,
  });
}

const asked = (question: unknown) => post(JSON.stringify({ question }));

function streamed(lines: string[]) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const line of lines) controller.enqueue(encoder.encode(line));
        controller.close();
      },
    }),
    { headers: { "Content-Type": "application/x-ndjson" } }
  );
}

async function route() {
  return (await import("@/app/api/hearings/[hearingId]/ask/route")).POST;
}

beforeEach(() => {
  mockAskAboutHearing.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/hearings/[hearingId]/ask", () => {
  it("streams the API's answer through, uncached and unchanged", async () => {
    mockAskAboutHearing.mockResolvedValue(streamed(ANSWER));
    const POST = await route();

    const response = await POST(asked(`  ${QUESTION} `), context());

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/x-ndjson");
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-transform"
    );
    expect(await response.text()).toBe(ANSWER.join(""));
    expect(mockAskAboutHearing).toHaveBeenCalledWith(
      HEARING_ID,
      QUESTION,
      { bearerToken: null },
      expect.any(AbortSignal)
    );
  });

  it("passes each piece of the answer on as it comes, before the answer is finished", async () => {
    const encoder = new TextEncoder();
    let finish: () => void = () => undefined;
    mockAskAboutHearing.mockResolvedValue(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(ANSWER[0]));
            finish = () => {
              controller.enqueue(encoder.encode(ANSWER[2]));
              controller.close();
            };
          },
        })
      )
    );
    const POST = await route();

    const response = await POST(asked(QUESTION), context());
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const first = await reader.read();
    finish();

    expect(new TextDecoder().decode(first.value)).toBe(ANSWER[0]);
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      ANSWER[2]
    );
    expect((await reader.read()).done).toBe(true);
  });

  it("stops the answer at the API when the browser goes away", async () => {
    mockAskAboutHearing.mockResolvedValue(streamed(ANSWER));
    const POST = await route();
    const browser = new AbortController();
    const request = new NextRequest(
      `http://localhost/api/hearings/${HEARING_ID}/ask`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: JSON.stringify({ question: QUESTION }),
        signal: browser.signal,
      }
    );

    await POST(request, context());
    const signal: AbortSignal = mockAskAboutHearing.mock.calls[0][3];

    expect(signal.aborted).toBe(false);
    browser.abort();
    expect(signal.aborted).toBe(true);
  });

  it.each([
    ["no question", "{}"],
    ["a number", JSON.stringify({ question: 12 })],
    ["only spaces", JSON.stringify({ question: "   " })],
    ["a body that is not JSON", "What was said?"],
    ["over 500 characters", JSON.stringify({ question: "x".repeat(501) })],
  ])("refuses %s (400) without calling the API", async (_label, body) => {
    const POST = await route();

    const response = await POST(post(body), context());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: NO_QUESTION });
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("refuses a body over 4 KB (413) without calling the API", async () => {
    const POST = await route();
    const body = JSON.stringify({ question: "x".repeat(5000) });

    const response = await POST(
      post(body, { "Content-Length": String(body.length) }),
      context()
    );

    expect(response.status).toBe(413);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("answers 404 for an id that is not a hearing's, without calling the API", async () => {
    const POST = await route();

    const response = await POST(asked(QUESTION), context("../jobs"));

    expect(response.status).toBe(404);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it.each([
    [404, undefined, 404, { error: "Hearing not found" }],
    [
      403,
      "hearing_assistant_disabled",
      403,
      {
        error: "Ask about this hearing is switched off.",
        code: "hearing_assistant_disabled",
      },
    ],
    [
      429,
      undefined,
      429,
      { error: "You've asked a lot of questions. Try again later." },
    ],
    [
      403,
      "permission_denied",
      403,
      { error: "You can't ask about this hearing." },
    ],
    [413, undefined, 502, { error: NOT_ASKED }],
    [422, undefined, 400, { error: NO_QUESTION }],
    [500, undefined, 502, { error: NOT_ASKED }],
  ])("answers the API's %i (%s) as %i, with nothing the API said", async (apiStatus, code, status, body) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockAskAboutHearing.mockRejectedValue(
      new MockBackendApiError(`Backend said ${QUESTION}`, apiStatus, code)
    );
    const POST = await route();

    const response = await POST(asked(QUESTION), context());

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
  });

  it("passes on a refusal of who the user is, for the refusal watcher", async () => {
    mockAskAboutHearing.mockRejectedValue(
      new MockBackendApiError("Backend said no", 403, "context_required")
    );
    const POST = await route();

    const response = await POST(asked(QUESTION), context());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      detail: { code: "context_required", message: "Your access has changed." },
    });
  });

  it("logs a failure without the question", async () => {
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    mockAskAboutHearing.mockRejectedValue(
      new MockBackendApiError(`Backend said ${QUESTION}`, 500)
    );
    const POST = await route();

    await POST(asked(QUESTION), context());

    expect(logged).toHaveBeenCalledWith(
      "Failed to ask about a hearing",
      "500 req-1"
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain("lorry");
  });

  it("answers 502 when the API cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockAskAboutHearing.mockRejectedValue(new TypeError("fetch failed"));
    const POST = await route();

    const response = await POST(asked(QUESTION), context());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: NOT_ASKED });
  });
});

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

const readSession = vi.hoisted(() => ({ fails: false }));
vi.mock("@/lib/recording/auth-utils", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/recording/auth-utils")>();
  return {
    ...actual,
    getBackendAuthContext: (request: Request) =>
      readSession.fails
        ? Promise.reject(new Error("The session store is down"))
        : actual.getBackendAuthContext(request),
  };
});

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

function streamedPost(body: ReadableStream<Uint8Array>) {
  const init = {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body,
    duplex: "half",
  };
  return new NextRequest(
    `http://localhost/api/hearings/${HEARING_ID}/ask`,
    init as ConstructorParameters<typeof NextRequest>[1]
  );
}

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

async function seedSession(id: string, appToken: string) {
  const { writeSession } = await import("@/lib/auth/session-store");
  await writeSession(id, {
    idToken: "entra-id-token",
    appToken,
    appTokenExpiresAt: Date.now() + 5 * 60 * 1000,
    idTokenExpiresAt: Date.now() + 60 * 60 * 1000,
    user: {
      oid: "oid-1",
      name: "Judge",
      email: "judge@example.test",
      roles: [],
    },
    createdAt: Date.now(),
  });
}

beforeEach(() => {
  mockAskAboutHearing.mockReset();
  readSession.fails = false;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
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

  it("counts a question's characters as the API does, an emoji as one", async () => {
    mockAskAboutHearing.mockResolvedValue(streamed(ANSWER));
    const POST = await route();
    const question = `${"x".repeat(499)}${String.fromCodePoint(0x1f600)}`;

    const response = await POST(asked(question), context());

    expect(response.status).toBe(200);
    expect(mockAskAboutHearing).toHaveBeenCalledWith(
      HEARING_ID,
      question,
      { bearerToken: null },
      expect.any(AbortSignal)
    );
  });

  it("refuses a body over 4 KB that doesn't give its length (413), counting bytes", async () => {
    const POST = await route();
    const body = JSON.stringify({
      question: QUESTION,
      more: String.fromCodePoint(0xe9).repeat(2100),
    });

    const response = await POST(post(body), context());

    expect(response.status).toBe(413);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("stops reading a body once it passes 4 KB, and closes the connection", async () => {
    const POST = await route();
    let pulled = 0;
    const kilobytes = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 64) controller.close();
        else controller.enqueue(new Uint8Array(1024).fill(32));
      },
    });

    const response = await POST(streamedPost(kilobytes), context());

    expect(response.status).toBe(413);
    expect(response.headers.get("connection")).toBe("close");
    expect(pulled).toBeLessThan(10);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("refuses a request with no body (400)", async () => {
    const POST = await route();
    const request = new NextRequest(
      `http://localhost/api/hearings/${HEARING_ID}/ask`,
      { method: "POST" }
    );

    const response = await POST(request, context());

    expect(response.status).toBe(400);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("refuses a body over 4 KB (413) when it can't be told to stop", async () => {
    const POST = await route();
    let pulled = 0;
    const stubborn = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 64) controller.close();
        else controller.enqueue(new Uint8Array(1024).fill(32));
      },
      cancel() {
        throw new Error("can't stop");
      },
    });

    const response = await POST(streamedPost(stubborn), context());

    expect(response.status).toBe(413);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("refuses a body that fails part-way (400)", async () => {
    const POST = await route();
    let pulled = 0;
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 1) controller.error(new Error("the connection broke"));
        else controller.enqueue(new TextEncoder().encode('{"question": "What'));
      },
    });

    const response = await POST(streamedPost(broken), context());

    expect(response.status).toBe(400);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("refuses a body said to be over 4 KB (413) without reading it", async () => {
    const POST = await route();
    const body = JSON.stringify({ question: "x".repeat(5000) });
    const request = post(body, { "Content-Length": String(body.length) });

    const response = await POST(request, context());

    expect(response.status).toBe(413);
    expect(response.headers.get("connection")).toBe("close");
    expect(request.bodyUsed).toBe(false);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  describe("with login enabled (AUTH_ENABLED=true)", () => {
    // The proxy does not run on this route (proxy.ts), so the route gives
    // the 401 the proxy gives other /api/* requests without a session.
    it("answers 401 without a session, before reading the body or calling the API, and closes the connection", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const POST = await route();
      const request = asked(QUESTION);

      const response = await POST(request, context());

      expect(response.status).toBe(401);
      expect(response.headers.get("connection")).toBe("close");
      expect(request.bodyUsed).toBe(false);
      expect(mockAskAboutHearing).not.toHaveBeenCalled();
    });

    it("answers 401 for a session cookie that can't be decoded, as for none, and closes the connection", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const POST = await route();
      const request = post(JSON.stringify({ question: QUESTION }), {
        cookie: "transcribe_session=%",
      });

      const response = await POST(request, context());

      expect(response.status).toBe(401);
      expect(response.headers.get("connection")).toBe("close");
      expect(request.bodyUsed).toBe(false);
      expect(mockAskAboutHearing).not.toHaveBeenCalled();
    });

    it("answers 401 for a session cookie with no session behind it", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const POST = await route();

      const response = await POST(
        post(JSON.stringify({ question: QUESTION }), {
          cookie: "transcribe_session=unknown",
        }),
        context()
      );

      expect(response.status).toBe(401);
      expect(mockAskAboutHearing).not.toHaveBeenCalled();
    });

    it("asks with the session's token", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      await seedSession("sess-ask", "app-token");
      mockAskAboutHearing.mockResolvedValue(streamed(ANSWER));
      const POST = await route();

      const response = await POST(
        post(JSON.stringify({ question: QUESTION }), {
          cookie: "transcribe_session=sess-ask",
        }),
        context()
      );

      expect(response.status).toBe(200);
      expect(mockAskAboutHearing.mock.calls[0][2]).toMatchObject({
        bearerToken: "app-token",
      });
    });
  });

  it("answers 401 without a session on a PR preview, as the proxy does there, and closes the connection", async () => {
    vi.stubEnv("AUTH_ENABLED", "false");
    vi.stubEnv("PREVIEW_USER_SIGN_IN", "true");
    const POST = await route();
    const request = asked(QUESTION);

    const response = await POST(request, context());

    expect(response.status).toBe(401);
    expect(response.headers.get("connection")).toBe("close");
    expect(request.bodyUsed).toBe(false);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("answers 502 when the session can't be read, without reading the body, and closes the connection", async () => {
    readSession.fails = true;
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const POST = await route();
    const request = asked(QUESTION);

    const response = await POST(request, context());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: NOT_ASKED });
    expect(response.headers.get("connection")).toBe("close");
    expect(request.bodyUsed).toBe(false);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith(
      "Failed to read the session to ask about a hearing",
      "Error"
    );
  });

  it.each([
    "DELETE",
    "OPTIONS",
    "PATCH",
    "PUT",
  ] as const)("refuses %s (405) without reading its body, and closes the connection", async (method) => {
    const handlers = await import("@/app/api/hearings/[hearingId]/ask/route");
    const request = new NextRequest(
      `http://localhost/api/hearings/${HEARING_ID}/ask`,
      { method, body: "x".repeat(8192) }
    );

    const response = await handlers[method]();

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("connection")).toBe("close");
    expect(request.bodyUsed).toBe(false);
    expect(mockAskAboutHearing).not.toHaveBeenCalled();
  });

  it("refuses GET (405), closing the connection", async () => {
    const { GET } = await import("@/app/api/hearings/[hearingId]/ask/route");

    const response = await GET();

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("connection")).toBe("close");
  });

  it("answers 404 for an id that is not a hearing's, without reading the body or calling the API", async () => {
    const POST = await route();
    const request = asked(QUESTION);

    const response = await POST(request, context("../jobs"));

    expect(response.status).toBe(404);
    expect(response.headers.get("connection")).toBe("close");
    expect(request.bodyUsed).toBe(false);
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

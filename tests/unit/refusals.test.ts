import { afterEach, describe, expect, it, vi } from "vitest";
import {
  probeForRefusal,
  refusalCodeIn,
  reportXhrRefusal,
  SESSION_ENDED,
  watchRefusals,
} from "@/lib/access/refusals";

// DIAAT-373: one watcher on fetch for the API's refusals that are about who the
// user is (context_changed, context_required, user_deactivated, dictation_disabled).

describe("refusalCodeIn", () => {
  it.each([
    [{ detail: { code: "user_deactivated", message: "x" } }, "user_deactivated"],
    [{ code: "context_changed" }, "context_changed"],
    [{ detail: "plain text" }, undefined],
    [{ detail: { message: "no code" } }, undefined],
    [null, undefined],
    ["x", undefined],
  ])("%j -> %s", (body, expected) => {
    expect(refusalCodeIn(body)).toBe(expected);
  });
});

describe("watchRefusals", () => {
  const original = window.fetch;
  afterEach(() => {
    window.fetch = original;
  });
  const respond = (status: number, body: unknown) => {
    window.fetch = vi.fn(async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  };

  it.each([
    [403, "context_required"],
    [403, "user_deactivated"],
    [403, "dictation_disabled"],
    [403, "permission_denied"],
    [409, "context_changed"],
  ])("tells every listener about a %s %s, and still hands the response on", async (status, code) => {
    respond(status, { detail: { code, message: "m" } });
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = watchRefusals(first);
    const stopSecond = watchRefusals(second);

    const response = await window.fetch("/api/x");

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ detail: { code, message: "m" } });
    await vi.waitFor(() => expect(first).toHaveBeenCalledWith(code, status));
    expect(second).toHaveBeenCalledWith(code, status);
    stopFirst();
    stopSecond();
  });

  it.each([
    [200, { detail: { code: "user_deactivated" } }],
    [500, { detail: { code: "user_deactivated" } }],
    [403, "not json"],
    [403, { detail: "no code" }],
  ])("is silent for a %s with %j", async (status, body) => {
    window.fetch = vi.fn(
      async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status })
    ) as typeof fetch;
    const listener = vi.fn();
    const stop = watchRefusals(listener);

    await window.fetch("/api/x");
    await new Promise((r) => setTimeout(r, 10));

    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  // DIAAT-565a: a 401 from the API is the session ending, whatever its own code says.
  describe("a 401 (the session has ended)", () => {
    it.each([
      ["/api/me/permissions", { detail: { code: "not_authenticated", message: "m" } }],
      ["http://localhost:8000/api/templates", { detail: { code: "invalid_token" } }],
      ["/api/x", "not json"],
    ])("tells the listeners session_ended for %s", async (url, body) => {
      window.fetch = vi.fn(
        async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 401 })
      ) as typeof fetch;
      const listener = vi.fn();
      const stop = watchRefusals(listener);

      const response = await window.fetch(url);

      expect(response.status).toBe(401);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(SESSION_ENDED, 401);
      stop();
    });

    it.each([
      "https://example.blob.core.windows.net/container/file?sas=1",
      "/auth/login",
    ])("says nothing for a 401 from somewhere other than the API: %s", async (url) => {
      window.fetch = vi.fn(async () => new Response("{}", { status: 401 })) as typeof fetch;
      const listener = vi.fn();
      const stop = watchRefusals(listener);

      await window.fetch(url);
      await new Promise((r) => setTimeout(r, 10));

      expect(listener).not.toHaveBeenCalled();
      stop();
    });

    it("reads the address of a Request or URL too", async () => {
      window.fetch = vi.fn(async () => new Response("{}", { status: 401 })) as typeof fetch;
      const listener = vi.fn();
      const stop = watchRefusals(listener);

      await window.fetch(new URL("/api/a", window.location.href));
      await window.fetch(new Request(new URL("/api/b", window.location.href)));

      expect(listener).toHaveBeenCalledTimes(2);
      stop();
    });
  });

  it("wraps fetch once however many listen, and puts it back when the last one stops", () => {
    respond(200, {});
    const before = window.fetch;
    const stopA = watchRefusals(() => undefined);
    const wrapped = window.fetch;
    expect(wrapped).not.toBe(before);
    const stopB = watchRefusals(() => undefined);
    expect(window.fetch).toBe(wrapped);

    stopA();
    expect(window.fetch).toBe(wrapped);
    stopB();
    expect(window.fetch).toBe(before);
  });
});

describe("reportXhrRefusal", () => {
  // Uploads use XMLHttpRequest (for progress), which the fetch watcher cannot see.
  const xhr = (status: number, responseText: string) => ({ status, responseText }) as XMLHttpRequest;

  it.each([
    [403, "context_required"],
    [403, "user_deactivated"],
    [409, "context_changed"],
  ])("tells the listeners about a %s %s from an upload", (status, code) => {
    const listener = vi.fn();
    const stop = watchRefusals(listener);

    reportXhrRefusal(xhr(status, JSON.stringify({ detail: { code, message: "m" } })));

    expect(listener).toHaveBeenCalledExactlyOnceWith(code, status);
    stop();
  });

  it("says nothing for other statuses, a body with no code, or a body that is not JSON", () => {
    const listener = vi.fn();
    const stop = watchRefusals(listener);

    reportXhrRefusal(xhr(500, JSON.stringify({ detail: { code: "context_changed" } })));
    reportXhrRefusal(xhr(403, JSON.stringify({ detail: "no code" })));
    reportXhrRefusal(xhr(403, "<Error><Code>AuthorizationFailure</Code></Error>"));
    reportXhrRefusal({ status: 409, get responseText(): string { throw new Error("not text"); } } as XMLHttpRequest);

    expect(listener).not.toHaveBeenCalled();
    stop();
  });
});

describe("probeForRefusal", () => {
  const original = window.fetch;
  afterEach(() => {
    window.fetch = original;
  });

  it("asks for the first byte, so a refusal of an <audio> source reaches the listeners", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ detail: { code: "context_changed", message: "m" } }), { status: 409 })
    );
    window.fetch = fetchMock as unknown as typeof fetch;
    const listener = vi.fn();
    const stop = watchRefusals(listener);

    await probeForRefusal("/api/audio/job-1?jurisdiction=ET");
    await vi.waitFor(() => expect(listener).toHaveBeenCalledExactlyOnceWith("context_changed", 409));

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/audio/job-1?jurisdiction=ET",
      expect.objectContaining({ headers: { Range: "bytes=0-0" } })
    );
    stop();
  });

  it("says nothing when the failure was not a refusal, or the network is down", async () => {
    window.fetch = vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    const listener = vi.fn();
    const stop = watchRefusals(listener);
    await probeForRefusal("/api/audio/job-1");

    window.fetch = vi.fn(async () => Promise.reject(new Error("down"))) as unknown as typeof fetch;
    await expect(probeForRefusal("/api/audio/job-1")).resolves.toBeUndefined();

    expect(listener).not.toHaveBeenCalled();
    stop();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessApiError,
  createAccessRequest,
  fetchCurrentJurisdiction,
  fetchMe,
  fetchMyAccessRequests,
  fetchPublicJurisdictions,
  postContext,
  postLeaveJurisdiction,
  postRefreshSession,
  withdrawAccessRequest,
} from "@/lib/access/api";
import { apiClient } from "@/lib/api-client";
import { ME } from "../access-helpers";

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));

const GET_FRESH = { method: "GET", cache: "no-store" };

async function refusalOf(call: Promise<unknown>): Promise<AccessApiError> {
  const error = await call.then(
    () => null,
    (reason: unknown) => reason
  );
  expect(error).toBeInstanceOf(AccessApiError);
  return error as AccessApiError;
}

describe("the access calls made through the API client", () => {
  beforeEach(() => {
    vi.mocked(apiClient.request).mockReset();
  });

  it.each([
    ["fetchMe", "/me/permissions", () => fetchMe(), GET_FRESH],
    [
      "fetchPublicJurisdictions",
      "/jurisdictions/public",
      () => fetchPublicJurisdictions(),
      GET_FRESH,
    ],
    [
      "fetchMyAccessRequests",
      "/access-requests/mine",
      () => fetchMyAccessRequests(),
      GET_FRESH,
    ],
    [
      "fetchCurrentJurisdiction",
      "/jurisdictions/current",
      () => fetchCurrentJurisdiction(),
      GET_FRESH,
    ],
    [
      "createAccessRequest",
      "/access-requests",
      () => createAccessRequest({ jurisdiction: "ET", roles: ["Judge"] }),
      {
        method: "POST",
        body: JSON.stringify({ jurisdiction: "ET", roles: ["Judge"] }),
      },
    ],
    [
      "withdrawAccessRequest",
      "/access-requests/request%201%2F2/withdraw",
      () => withdrawAccessRequest("request 1/2"),
      { method: "POST" },
    ],
  ] as const)("%s asks for %s and answers with its data", async (_name, endpoint, call, options) => {
    vi.mocked(apiClient.request).mockResolvedValue({
      data: { answer: "synthetic" },
    });

    await expect(call()).resolves.toEqual({ answer: "synthetic" });

    expect(apiClient.request).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      options
    );
  });

  it("refuses with the API's message, status and code", async () => {
    vi.mocked(apiClient.request).mockResolvedValue({
      error: "You may not do that",
      status: 403,
      code: "permission_denied",
    });

    const error = await refusalOf(fetchMe());

    expect(error.message).toBe("You may not do that");
    expect(error.status).toBe(403);
    expect(error.code).toBe("permission_denied");
  });

  it("refuses an answer with no data even when it names no error", async () => {
    vi.mocked(apiClient.request).mockResolvedValue({ status: 204 });

    const error = await refusalOf(fetchMyAccessRequests());

    expect(error.message).toBe("Request failed");
    expect(error.status).toBe(204);
    expect(error.code).toBeUndefined();
  });

  it("refuses an answer that has data but also an error", async () => {
    vi.mocked(apiClient.request).mockResolvedValue({
      data: [],
      error: "Partly failed",
    });

    const error = await refusalOf(fetchPublicJurisdictions());

    expect(error.message).toBe("Partly failed");
  });
});

describe("the access calls made to this app's /auth routes", () => {
  const fetchMock = vi.fn();
  const answer = (status: number, body: unknown) =>
    ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }) as Response;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [
      "postContext",
      "/auth/context",
      () => postContext({ jurisdiction: "IAC", role: "Judge" }),
      {
        method: "POST",
        body: JSON.stringify({ jurisdiction: "IAC", role: "Judge" }),
      },
    ],
    [
      "postLeaveJurisdiction",
      "/auth/jurisdictions/IAC%2FNorth",
      () => postLeaveJurisdiction("IAC/North"),
      { method: "DELETE" },
    ],
    [
      "postRefreshSession",
      "/auth/session",
      () => postRefreshSession(),
      { method: "POST" },
    ],
  ] as const)("%s calls %s from this origin, uncached, and answers with me", async (_name, path, call, init) => {
    fetchMock.mockResolvedValue(answer(200, ME.judge));

    await expect(call()).resolves.toEqual(ME.judge);

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(path, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
    });
  });

  it("refuses with the route's own message and code", async () => {
    fetchMock.mockResolvedValue(
      answer(409, {
        detail: {
          code: "context_changed",
          message: "Another tab changed the context",
        },
      })
    );

    const error = await refusalOf(postRefreshSession());

    expect(error.message).toBe("Another tab changed the context");
    expect(error.status).toBe(409);
    expect(error.code).toBe("context_changed");
  });

  it("refuses with the status alone when the detail says nothing usable", async () => {
    fetchMock.mockResolvedValue(
      answer(500, { detail: { code: 7, message: ["not text"] } })
    );

    const error = await refusalOf(
      postContext({ jurisdiction: null, role: "Administrator" })
    );

    expect(error.message).toBe("HTTP error! status: 500");
    expect(error.status).toBe(500);
    expect(error.code).toBeUndefined();
  });

  it("refuses with the status alone when the body is not JSON", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    } as unknown as Response);

    const error = await refusalOf(postRefreshSession());

    expect(error.message).toBe("HTTP error! status: 502");
    expect(error.status).toBe(502);
  });

  it("refuses with the status alone when the body has no detail", async () => {
    fetchMock.mockResolvedValue(answer(401, null));

    const error = await refusalOf(postRefreshSession());

    expect(error.message).toBe("HTTP error! status: 401");
    expect(error.code).toBeUndefined();
  });

  it("refuses with the network's message when the request cannot be made", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const error = await refusalOf(postRefreshSession());

    expect(error.message).toBe("Failed to fetch");
    expect(error.status).toBeUndefined();
    expect(error.code).toBeUndefined();
  });

  it("calls it a network error when the failure is not an Error", async () => {
    fetchMock.mockRejectedValue("connection reset");

    const error = await refusalOf(postRefreshSession());

    expect(error.message).toBe("Network error");
  });
});

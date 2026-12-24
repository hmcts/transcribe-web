import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_CONTENT_DISPOSITION,
  DAY_ID,
  DOCX_MEDIA_TYPE,
  HEARING_ID,
} from "../../../../../lib/transcript-export-contract";

const { mockExport, MockBackendApiError } = vi.hoisted(() => {
  class MockBackendApiError extends Error {
    constructor(
      message: string,
      public status: number,
      public requestId?: string,
      public code?: string
    ) {
      super(message);
      this.name = "BackendApiError";
    }
  }
  return { mockExport: vi.fn(), MockBackendApiError };
});

vi.mock("@/lib/recording/api-client", () => ({
  getHearingTranscriptExport: mockExport,
  BackendApiError: MockBackendApiError,
}));

const mockContext = vi.hoisted(() => vi.fn());
vi.mock("@/lib/recording/auth-utils", () => ({
  getBackendAuthContext: mockContext,
}));

import { GET } from "@/app/api/hearings/[hearingId]/export/route";
import {
  API_REFUSALS,
  apiFileResponse,
} from "../../../../../lib/transcript-export-contract";

function call(query = "", hearingId = HEARING_ID) {
  return GET(
    new NextRequest(
      `http://localhost/api/hearings/${hearingId}/export${query}`
    ),
    { params: Promise.resolve({ hearingId }) }
  );
}

const fail = (status: number, code?: string, requestId?: string) =>
  new MockBackendApiError("x", status, requestId, code);

beforeEach(() => {
  mockExport.mockReset();
  mockContext.mockReset();
  mockContext.mockResolvedValue({
    bearerToken: "tok",
    jurisdiction: "IAC",
    role: "Judge",
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("GET /api/hearings/[hearingId]/export", () => {
  it("sends the API's file on with its type and name, uncached", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9, 9]);
    mockExport.mockResolvedValue(apiFileResponse(bytes));

    const response = await call();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(DOCX_MEDIA_TYPE);
    expect(response.headers.get("Content-Disposition")).toBe(
      API_CONTENT_DISPOSITION
    );
    expect(response.headers.get("Content-Length")).toBe(String(bytes.length));
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("asks the API as the caller, for every day when no day is named", async () => {
    mockExport.mockResolvedValue(apiFileResponse());
    await call();
    expect(mockExport).toHaveBeenCalledWith(
      HEARING_ID,
      {},
      {
        bearerToken: "tok",
        jurisdiction: "IAC",
        role: "Judge",
      }
    );
    mockExport.mockClear();
    mockExport.mockResolvedValue(apiFileResponse());
    await call("?day=all");
    expect(mockExport.mock.calls[0][1]).toEqual({});
  });

  it("asks for one day by its id", async () => {
    mockExport.mockResolvedValue(apiFileResponse());
    await call(`?day=${DAY_ID}`);
    expect(mockExport.mock.calls[0][1]).toEqual({ day: DAY_ID });
  });

  it.each([
    ["a day that is not an id", "?day=yesterday", HEARING_ID],
    ["an empty day", "?day=", HEARING_ID],
    ["a hearing id that is not an id", "", "../../jobs"],
  ])("answers 404 without asking the API for %s", async (_name, query, id) => {
    const response = await call(query, id);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Hearing not found" });
    expect(mockExport).not.toHaveBeenCalled();
  });

  it("works without a session context, as the other routes do", async () => {
    mockContext.mockResolvedValue({ bearerToken: null });
    mockExport.mockResolvedValue(apiFileResponse());
    expect((await call()).status).toBe(200);
    expect(mockExport.mock.calls[0][2]).toEqual({ bearerToken: null });
  });

  it.each([
    ["the flag is off", fail(404, "transcript_export_off")],
    ["the day is not one of the hearing's", fail(404, "day_not_found")],
    ["the hearing is not the caller's", fail(404)],
    ["the caller may not read it", fail(403)],
  ])("answers a plain 404 when %s, saying nothing more", async (_name, error) => {
    mockExport.mockRejectedValue(error);
    const response = await call();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Hearing not found" });
  });

  it("answers 409 with the words for a hearing with no transcript", async () => {
    mockExport.mockRejectedValue(fail(409, "no_transcript", "req-9"));
    const response = await call();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "This hearing has no transcript to export yet.",
      code: "no_transcript",
      request_id: "req-9",
    });
  });

  it("passes on 413 and 503, with their codes, so the screen can offer one day at a time", async () => {
    mockExport.mockRejectedValue(fail(413, "export_too_large"));
    const tooLarge = await call();
    expect(tooLarge.status).toBe(413);
    expect((await tooLarge.json()).code).toBe("export_too_large");

    mockExport.mockRejectedValue(fail(503, "export_timeout", "req-1"));
    const timeout = await call();
    expect(timeout.status).toBe(503);
    expect(await timeout.json()).toMatchObject({
      code: "export_timeout",
      request_id: "req-1",
    });
  });

  it.each([
    ["an API failure", fail(500, undefined, "req-5"), "req-5"],
    ["an unknown 409", fail(409, "something_else"), undefined],
    ["a 503 with no code", fail(503), undefined],
    ["a 401", fail(401), undefined],
  ])("answers 502 with a plain message for %s", async (_name, error, requestId) => {
    mockExport.mockRejectedValue(error);
    const response = await call();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "The transcript could not be exported. Try again.",
      ...(requestId ? { request_id: requestId } : {}),
    });
  });

  it("answers 502 when the API cannot be reached", async () => {
    mockExport.mockRejectedValue(new TypeError("fetch failed"));
    const response = await call();
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "The transcript could not be exported. Try again.",
    });
  });

  it.each([
    [403, "context_required"],
    [403, "user_deactivated"],
    [409, "context_changed"],
  ])("passes on an identity refusal (%i %s) for the stale-tab notice", async (status, code) => {
    mockExport.mockRejectedValue(fail(status, code));
    const response = await call();
    expect(response.status).toBe(status);
    expect((await response.json()).detail.code).toBe(code);
  });

  it("holds the API's refusal bodies to what the route reads (contract)", () => {
    // If backend-7 changes a status or code, this names it: the route maps these.
    const seen = (
      Object.entries(API_REFUSALS) as [string, () => Response][]
    ).map(([name, make]) => [name, make().status]);
    expect(Object.fromEntries(seen)).toEqual({
      flagOff: 404,
      notFound: 404,
      dayNotFound: 404,
      noTranscript: 409,
      tooLarge: 413,
      timeout: 503,
      noPermission: 403,
      serverError: 500,
    });
  });
});

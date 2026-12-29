import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BackendApiError,
  getHearingTranscriptExport,
} from "@/lib/recording/api-client";
import {
  API_CONTENT_DISPOSITION,
  API_REFUSALS,
  apiFileResponse,
  DAY_ID,
  DOCX_MEDIA_TYPE,
  HEARING_ID,
} from "./transcript-export-contract";

// The server client's side of backend-7's contract (DIAAT-561).

const BACKEND = "http://localhost:8001";

function mockFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("getHearingTranscriptExport", () => {
  it("asks for the Word file of every day, as the caller", async () => {
    const fetchMock = mockFetch(apiFileResponse());
    const response = await getHearingTranscriptExport(
      HEARING_ID,
      {},
      { bearerToken: "tok", jurisdiction: "IAC", role: "Judge" }
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      `${BACKEND}/api/v1/hearings/${HEARING_ID}/transcript-export?format=docx`
    );
    expect(init.method).toBeUndefined();
    expect(init.headers).toEqual({
      Authorization: "Bearer tok",
      "X-Jurisdiction": "IAC",
      "X-Role": "Judge",
    });
    expect(init.cache).toBe("no-store");
    // The body is handed on unread, so a route can send it on as it comes.
    expect(response.bodyUsed).toBe(false);
    expect(response.headers.get("Content-Type")).toBe(DOCX_MEDIA_TYPE);
    expect(response.headers.get("Content-Disposition")).toBe(
      API_CONTENT_DISPOSITION
    );
  });

  it("names one day by its job id", async () => {
    const fetchMock = mockFetch(apiFileResponse());
    await getHearingTranscriptExport(HEARING_ID, { day: DAY_ID }, null);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${BACKEND}/api/v1/hearings/${HEARING_ID}/transcript-export?format=docx&day=${DAY_ID}`
    );
  });

  it("sends no Authorization header without a session", async () => {
    const fetchMock = mockFetch(apiFileResponse());
    await getHearingTranscriptExport(HEARING_ID, {}, null);
    expect(fetchMock.mock.calls[0][1].headers).toEqual({});
  });

  it.each([
    ["the flag is off", API_REFUSALS.flagOff, 404, "transcript_export_off"],
    ["there is no transcript", API_REFUSALS.noTranscript, 409, "no_transcript"],
    ["it is too large", API_REFUSALS.tooLarge, 413, "export_too_large"],
    ["it takes too long", API_REFUSALS.timeout, 503, "export_timeout"],
    [
      "the day is not one of the hearing's",
      API_REFUSALS.dayNotFound,
      404,
      "day_not_found",
    ],
  ])("throws with the API's code when %s", async (_name, refusal, status, code) => {
    mockFetch(refusal());
    const error = await getHearingTranscriptExport(HEARING_ID, {}, null).catch(
      (err) => err
    );
    expect(error).toBeInstanceOf(BackendApiError);
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
    expect(error.requestId).toBe("req-123");
  });

  it("throws for a plain-string refusal, without a code", async () => {
    mockFetch(API_REFUSALS.notFound());
    const error = await getHearingTranscriptExport(HEARING_ID, {}, null).catch(
      (err) => err
    );
    expect(error.status).toBe(404);
    expect(error.code).toBeUndefined();
  });
});

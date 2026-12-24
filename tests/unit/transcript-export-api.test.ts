import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTabContext } from "@/lib/jurisdiction-session";
import {
  exportTranscript,
  TranscriptExportError,
} from "@/lib/recording/transcript-export-api";
import {
  API_CONTENT_DISPOSITION,
  DAY_ID,
  DOCX_MEDIA_TYPE,
  HEARING_ID,
} from "../recording/unit/lib/transcript-export-contract";

// The browser client's side of the export contract (DIAAT-561): the route's answers, as the route
// writes them (see tests/recording/unit/app/api/hearings/[hearingId]/export/route.test.ts).

function routeFile(bytes = new Uint8Array([1, 2, 3, 4])) {
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": DOCX_MEDIA_TYPE,
      "Content-Disposition": API_CONTENT_DISPOSITION,
    },
  });
}

function routeError(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("exportTranscript", () => {
  it("gives the file and the name the API chose", async () => {
    fetchMock.mockResolvedValue(routeFile(new Uint8Array([7, 8, 9])));

    const file = await exportTranscript(HEARING_ID);

    expect(file.fileName).toBe("Müller-Smith 12-3 transcript.docx");
    expect(file.blob.size).toBe(3);
    expect(new Uint8Array(await file.blob.arrayBuffer())).toEqual(
      new Uint8Array([7, 8, 9])
    );
  });

  it("asks the hearing's export route for every day, naming the tab's jurisdiction", async () => {
    fetchMock.mockResolvedValue(routeFile());
    setTabContext({ jurisdiction: "IAC", role: "Judge" });

    await exportTranscript(HEARING_ID);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/hearings/${HEARING_ID}/export`);
    expect(init.headers).toMatchObject({
      "X-Jurisdiction": "IAC",
      "X-Role": "Judge",
    });
  });

  it("asks for one day by its id, and treats 'all' as every day", async () => {
    fetchMock.mockImplementation(async () => routeFile());
    await exportTranscript(HEARING_ID, { day: DAY_ID });
    await exportTranscript(HEARING_ID, { day: "all" });
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/hearings/${HEARING_ID}/export?day=${DAY_ID}`
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      `/api/hearings/${HEARING_ID}/export`
    );
  });

  it("passes a cancel signal on", async () => {
    fetchMock.mockResolvedValue(routeFile());
    const controller = new AbortController();
    await exportTranscript(HEARING_ID, { signal: controller.signal });
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it("uses the fallback name when the route sends none", async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1])));
    expect((await exportTranscript(HEARING_ID)).fileName).toBe(
      "Hearing transcript.docx"
    );
  });

  it.each([
    [
      "no transcript",
      409,
      { error: "x", code: "no_transcript", request_id: "r1" },
      "This hearing has no transcript to export yet.",
      "no_transcript",
      "r1",
    ],
    [
      "too large",
      413,
      { error: "x", code: "export_too_large" },
      "This transcript is too large to export in one go. Export one day at a time.",
      "export_too_large",
      undefined,
    ],
    [
      "timeout",
      503,
      { error: "x", code: "export_timeout", request_id: "r2" },
      "The transcript could not be exported in time. Try again, or export one day at a time.",
      "export_timeout",
      "r2",
    ],
    [
      "not found",
      404,
      { error: "Hearing not found" },
      "Hearing not found",
      undefined,
      undefined,
    ],
    [
      "a failure with an error reference",
      502,
      { error: "x", request_id: "r3" },
      "The transcript could not be exported. Try again.",
      undefined,
      "r3",
    ],
    [
      "an identity refusal",
      409,
      {
        detail: {
          code: "context_changed",
          message: "Your access has changed.",
        },
      },
      "The transcript could not be exported. Try again.",
      "context_changed",
      undefined,
    ],
  ])("throws a readable error for %s", async (_name, status, body, message, code, requestId) => {
    fetchMock.mockResolvedValue(routeError(status, body));

    const error = await exportTranscript(HEARING_ID).catch((err) => err);

    expect(error).toBeInstanceOf(TranscriptExportError);
    expect(error.message).toBe(message);
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
    expect(error.requestId).toBe(requestId);
  });

  it("does not show the route's own text, only the words it owns", async () => {
    fetchMock.mockResolvedValue(routeError(502, { error: "stack trace here" }));
    const error = await exportTranscript(HEARING_ID).catch((err) => err);
    expect(error.message).toBe(
      "The transcript could not be exported. Try again."
    );
  });

  it("throws the plain failure when the answer is not JSON (a proxy's page)", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Bad gateway</html>", { status: 502 })
    );
    const error = await exportTranscript(HEARING_ID).catch((err) => err);
    expect(error).toBeInstanceOf(TranscriptExportError);
    expect(error.status).toBe(502);
    expect(error.message).toBe(
      "The transcript could not be exported. Try again."
    );
  });

  it("throws the plain failure, status 0, when there is no answer", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await exportTranscript(HEARING_ID).catch((err) => err);
    expect(error).toBeInstanceOf(TranscriptExportError);
    expect(error.status).toBe(0);
  });

  it("throws the plain failure when the file stops part way", async () => {
    const broken = routeFile();
    vi.spyOn(broken, "blob").mockRejectedValue(new TypeError("terminated"));
    fetchMock.mockResolvedValue(broken);
    const error = await exportTranscript(HEARING_ID).catch((err) => err);
    expect(error).toBeInstanceOf(TranscriptExportError);
    expect(error.status).toBe(200);
  });

  it("lets a cancel through as a cancel, not a failure", async () => {
    fetchMock.mockRejectedValue(new DOMException("Aborted", "AbortError"));
    const error = await exportTranscript(HEARING_ID).catch((err) => err);
    expect(error).not.toBeInstanceOf(TranscriptExportError);
    expect(error.name).toBe("AbortError");
  });

  it("lets a cancel while the file arrives through as a cancel", async () => {
    const response = routeFile();
    vi.spyOn(response, "blob").mockRejectedValue(
      new DOMException("Aborted", "AbortError")
    );
    fetchMock.mockResolvedValue(response);
    const error = await exportTranscript(HEARING_ID).catch((err) => err);
    expect(error.name).toBe("AbortError");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-560a, P-18: the create call's JSON goes as application/octet-stream (Front Door's WAF
// blocks the JSON content type on these paths, so a plain JSON POST fails only when deployed).

const env = vi.hoisted(() => ({ local: true }));
vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => env.local,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
}));

import { createHearing } from "@/lib/hearings/hearing-start";
import {
  createHearingRecord,
  deleteHearingRecord,
  HEARING_RECORD_DELETE_NOT_FOUND,
  HEARING_RECORD_DELETE_RETRY,
  HEARING_RECORDS_CONTENT_TYPE,
  HearingRecordsError,
} from "@/lib/hearings/records-api";

const mockFetch = vi.fn();
beforeEach(() => {
  global.fetch = mockFetch;
});
afterEach(() => mockFetch.mockReset());

function reply(body: unknown, status = 201) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: vi.fn().mockReturnValue(null) },
    json: vi.fn().mockResolvedValue(body),
  };
}

const RECORD = {
  hearing_id: "h-1",
  case_reference: "AB/1",
  hearing_date: "2026-12-09",
  template: null,
  template_state: null,
  durable: true,
};

describe("createHearingRecord", () => {
  it("POSTs to /hearing-records with the body as octet-stream JSON text", async () => {
    mockFetch.mockResolvedValueOnce(reply(RECORD));
    const record = await createHearingRecord({
      case_reference: "AB/1",
      hearing_date: "2026-12-09",
      template_id: "t-1",
    });

    expect(record.hearing_id).toBe("h-1");
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/hearing-records$/);
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/octet-stream");
    expect(init.headers["Content-Type"]).toBe(HEARING_RECORDS_CONTENT_TYPE);
    expect(typeof init.body).toBe("string");
    expect(JSON.parse(init.body)).toEqual({
      case_reference: "AB/1",
      hearing_date: "2026-12-09",
      template_id: "t-1",
    });
  });

  it("raises a HearingRecordsError with the status and code when it is refused", async () => {
    mockFetch.mockResolvedValueOnce(
      reply(
        {
          detail: { code: "hearing_records_off", message: "Not switched on." },
        },
        404
      )
    );
    const failure = await createHearingRecord({ case_reference: "AB/1" }).catch(
      (error) => error
    );
    expect(failure).toBeInstanceOf(HearingRecordsError);
    expect(failure.status).toBe(404);
    expect(failure.code).toBe("hearing_records_off");
    expect(failure.message).toBe("Not switched on.");
  });

  it("raises a HearingRecordsError when the network fails", async () => {
    mockFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(
      createHearingRecord({ case_reference: "AB/1" })
    ).rejects.toBeInstanceOf(HearingRecordsError);
  });
});

describe("createHearing (the real starter)", () => {
  it("maps the input to the API's fields and returns the hearing id", async () => {
    mockFetch.mockResolvedValueOnce(reply(RECORD));
    const created = await createHearing({
      templateId: null,
      caseReference: "AB/1",
      hearingDate: null,
      idempotencyKey: "key-1",
    });
    expect(created).toEqual({ hearingId: "h-1" });
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({
      case_reference: "AB/1",
      hearing_date: null,
      template_id: null,
      idempotency_key: "key-1",
    });
  });

  it("sends no idempotency key when it has none", async () => {
    mockFetch.mockResolvedValueOnce(reply(RECORD));
    await createHearing({
      templateId: "t-1",
      caseReference: "AB/1",
      hearingDate: "2026-12-09",
    });
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).not.toHaveProperty(
      "idempotency_key"
    );
  });
});

describe("deleteHearingRecord", () => {
  it("DELETEs /hearing-records/<id> and resolves on 204", async () => {
    mockFetch.mockResolvedValueOnce(reply(undefined, 204));
    await expect(deleteHearingRecord("h/1")).resolves.toBeUndefined();
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/hearing-records\/h%2F1$/);
    expect(init.method).toBe("DELETE");
  });

  it("a 502 is a HearingRecordsError with the retry message", async () => {
    mockFetch.mockResolvedValueOnce(reply({ detail: "x" }, 502));
    const error = await deleteHearingRecord("h1").catch((e) => e);
    expect(error).toBeInstanceOf(HearingRecordsError);
    expect(error.status).toBe(502);
    expect(error.message).toBe(HEARING_RECORD_DELETE_RETRY);
  });

  it("a 404 is a failure, never success", async () => {
    mockFetch.mockResolvedValueOnce(reply({ detail: "nope" }, 404));
    const error = await deleteHearingRecord("h1").catch((e) => e);
    expect(error).toBeInstanceOf(HearingRecordsError);
    expect(error.message).toBe(HEARING_RECORD_DELETE_NOT_FOUND);
  });

  it("a network failure is a failure", async () => {
    mockFetch.mockRejectedValueOnce(new Error("offline"));
    await expect(deleteHearingRecord("h1")).rejects.toBeInstanceOf(
      HearingRecordsError
    );
  });
});

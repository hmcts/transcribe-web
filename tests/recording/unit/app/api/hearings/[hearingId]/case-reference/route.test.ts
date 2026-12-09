import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-459: a hearing's case reference, changed on its page.

const { mockSetCaseReference, MockBackendApiError } = vi.hoisted(() => {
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
  return { mockSetCaseReference: vi.fn(), MockBackendApiError };
});

vi.mock("@/lib/recording/api-client", () => ({
  setCaseReference: mockSetCaseReference,
  BackendApiError: MockBackendApiError,
}));

const HEARING_ID = "11111111-1111-4111-8111-111111111111";
const NOT_CHANGED = "The case reference could not be changed. Try again.";
const context = (hearingId = HEARING_ID) => ({
  params: Promise.resolve({ hearingId }),
});

function patch(body: string) {
  return new NextRequest(
    `http://localhost/api/hearings/${HEARING_ID}/case-reference`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body,
    }
  );
}

const typed = (caseReference: unknown) =>
  patch(JSON.stringify({ caseReference }));

async function route() {
  return (await import("@/app/api/hearings/[hearingId]/case-reference/route"))
    .PATCH;
}

beforeEach(() => {
  mockSetCaseReference.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PATCH /api/hearings/[hearingId]/case-reference", () => {
  it("changes the reference, less the spaces at its ends, and answers the hearing", async () => {
    mockSetCaseReference.mockResolvedValue({ id: HEARING_ID });
    const PATCH = await route();

    const response = await PATCH(typed("  PA/12345/2026 "), context());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ hearing: { id: HEARING_ID } });
    expect(mockSetCaseReference).toHaveBeenCalledWith(
      HEARING_ID,
      "PA/12345/2026",
      { bearerToken: null }
    );
  });

  it.each([
    ["no reference", "{}", "Enter a case reference"],
    [
      "a number",
      JSON.stringify({ caseReference: 12 }),
      "Enter a case reference",
    ],
    [
      "only spaces",
      JSON.stringify({ caseReference: "  " }),
      "Enter a case reference",
    ],
    ["a body that is not JSON", "not json", "Enter a case reference"],
    [
      "over 200 characters",
      JSON.stringify({ caseReference: "x".repeat(201) }),
      "Case reference must be 200 characters or fewer",
    ],
    [
      "a line break",
      JSON.stringify({ caseReference: "PA/1\n2026" }),
      "Case reference must be one line of text, without tabs or hidden characters",
    ],
  ])("refuses %s (400) without calling the API", async (_label, body, error) => {
    const PATCH = await route();

    const response = await PATCH(patch(body), context());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(mockSetCaseReference).not.toHaveBeenCalled();
  });

  it("answers 404 for an id that is not a hearing's, without calling the API", async () => {
    const PATCH = await route();

    const response = await PATCH(typed("PA/1/2026"), context("../jobs"));

    expect(response.status).toBe(404);
    expect(mockSetCaseReference).not.toHaveBeenCalled();
  });

  it.each([
    [404, 404, "Hearing not found"],
    [403, 403, NOT_CHANGED],
    [422, 400, NOT_CHANGED],
    [500, 502, NOT_CHANGED],
  ])("answers the API's %i as %i, with nothing the API said", async (apiStatus, status, error) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockSetCaseReference.mockRejectedValue(
      new MockBackendApiError("Backend said PA/1/2026", apiStatus)
    );
    const PATCH = await route();

    const response = await PATCH(typed("PA/1/2026"), context());

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
  });

  it("logs a failure without the reference", async () => {
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    mockSetCaseReference.mockRejectedValue(
      new MockBackendApiError("Backend said PA/1/2026", 500)
    );
    const PATCH = await route();

    await PATCH(typed("PA/1/2026"), context());

    expect(logged).toHaveBeenCalledWith(
      "Failed to change the case reference",
      "500 req-1"
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain("PA/1/2026");
  });

  it("passes on a refusal about who the user is, as it came", async () => {
    mockSetCaseReference.mockRejectedValue(
      new MockBackendApiError("x", 409, "context_changed")
    );
    const PATCH = await route();

    const response = await PATCH(typed("PA/1/2026"), context());

    expect(response.status).toBe(409);
    expect((await response.json()).detail.code).toBe("context_changed");
  });
});

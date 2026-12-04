import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-458: PATCH /api/jobs/[jobId]/segments/[index]/kind.

const { mockSetSegmentKind, MockBackendApiError } = vi.hoisted(() => {
  class MockBackendApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.name = "BackendApiError";
      this.status = status;
    }
  }
  return { mockSetSegmentKind: vi.fn(), MockBackendApiError };
});

vi.mock("@/lib/recording/api-client", () => ({
  setSegmentKind: mockSetSegmentKind,
  BackendApiError: MockBackendApiError,
}));

const SEGMENT_ID = "seg_00000000000000000000000000000002";

function makeRequest(body: unknown) {
  return new NextRequest(
    `http://localhost/api/jobs/job-1/segments/${SEGMENT_ID}/kind`,
    {
      method: "PATCH",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }
  );
}

const context = (index: string) => ({
  params: Promise.resolve({ jobId: "job-1", index }),
});

async function patch(body: unknown, index = SEGMENT_ID) {
  const { PATCH } = await import(
    "@/app/api/jobs/[jobId]/segments/[index]/kind/route"
  );
  return PATCH(makeRequest(body), context(index));
}

beforeEach(() => {
  mockSetSegmentKind.mockReset();
});

describe("PATCH /api/jobs/[jobId]/segments/[index]/kind", () => {
  it("marks one time an announcement was heard as speech and returns the job", async () => {
    mockSetSegmentKind.mockResolvedValue({ id: "job-1" });

    const response = await patch({ kind: "speech", phraseIndex: 2 });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ job: { id: "job-1" } });
    expect(mockSetSegmentKind).toHaveBeenCalledWith(
      "job-1",
      SEGMENT_ID,
      "speech",
      2,
      { bearerToken: null }
    );
  });

  it("marks a whole section when no phrase is given", async () => {
    mockSetSegmentKind.mockResolvedValue({ id: "job-1" });

    await patch({ kind: "announcement" });

    expect(mockSetSegmentKind).toHaveBeenCalledWith(
      "job-1",
      SEGMENT_ID,
      "announcement",
      undefined,
      { bearerToken: null }
    );
  });

  it("rejects a segment that is not an id with 422", async () => {
    const response = await patch({ kind: "speech" }, "2");

    expect(response.status).toBe(422);
    expect(mockSetSegmentKind).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { kind: "noise" },
    { kind: "speech", phraseIndex: -1 },
    { kind: "speech", phraseIndex: 1.5 },
    { kind: "speech", phraseIndex: "1" },
    null,
    "not json",
  ])("rejects a missing or malformed body (%j) with 422", async (body) => {
    const response = await patch(body);

    expect(response.status).toBe(422);
    expect(mockSetSegmentKind).not.toHaveBeenCalled();
  });

  it("passes a backend error status through", async () => {
    mockSetSegmentKind.mockRejectedValue(
      new MockBackendApiError("Segment is not an automated announcement", 422)
    );

    const response = await patch({ kind: "speech" });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "Segment is not an automated announcement",
    });
  });

  it("answers 502 when the API cannot be reached", async () => {
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    mockSetSegmentKind.mockRejectedValue(new Error("connect ECONNREFUSED"));

    const response = await patch({ kind: "speech" });

    expect(response.status).toBe(502);
    logged.mockRestore();
  });
});

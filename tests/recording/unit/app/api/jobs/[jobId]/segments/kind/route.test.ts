import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-458: PATCH /api/jobs/[jobId]/segments/[index]/kind.

const { mockSetSegmentKind, MockBackendApiError } = vi.hoisted(() => {
  class MockBackendApiError extends Error {
    status: number;
    requestId?: string;
    constructor(message: string, status: number, requestId?: string) {
      super(message);
      this.name = "BackendApiError";
      this.status = status;
      this.requestId = requestId;
    }
  }
  return { mockSetSegmentKind: vi.fn(), MockBackendApiError };
});

vi.mock("@/lib/recording/api-client", () => ({
  setSegmentKind: mockSetSegmentKind,
  BackendApiError: MockBackendApiError,
}));

const JOB_ID = "11111111-1111-1111-1111-111111111111";
const SEGMENT_ID = "seg_00000000000000000000000000000002";

function makeRequest(body: unknown) {
  return new NextRequest(
    `http://localhost/api/jobs/${JOB_ID}/segments/${SEGMENT_ID}/kind`,
    {
      method: "PATCH",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }
  );
}

const context = (index: string, jobId: string) => ({
  params: Promise.resolve({ jobId, index }),
});

async function patch(body: unknown, index = SEGMENT_ID, jobId = JOB_ID) {
  const { PATCH } = await import(
    "@/app/api/jobs/[jobId]/segments/[index]/kind/route"
  );
  return PATCH(makeRequest(body), context(index, jobId));
}

beforeEach(() => {
  mockSetSegmentKind.mockReset();
});

describe("PATCH /api/jobs/[jobId]/segments/[index]/kind", () => {
  it("marks one time an announcement was heard as speech and returns the job", async () => {
    mockSetSegmentKind.mockResolvedValue({ id: JOB_ID });

    const response = await patch({ kind: "speech", phraseIndex: 2 });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ job: { id: JOB_ID } });
    expect(mockSetSegmentKind).toHaveBeenCalledWith(
      JOB_ID,
      SEGMENT_ID,
      "speech",
      2,
      { bearerToken: null }
    );
  });

  it("marks a whole section when no phrase is given", async () => {
    mockSetSegmentKind.mockResolvedValue({ id: JOB_ID });

    await patch({ kind: "announcement" });

    expect(mockSetSegmentKind).toHaveBeenCalledWith(
      JOB_ID,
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

  // Next.js decodes the parameter, so these would otherwise reach the API's path.
  it.each([
    "x/../../../health",
    `${JOB_ID}?probe=1#`,
    "..",
    "job-1",
  ])("rejects a job id that is not one (%j) with 422", async (jobId) => {
    const response = await patch({ kind: "speech" }, SEGMENT_ID, jobId);

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Invalid job id" });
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

  it("passes on a backend error's status and request id, and none of the API's own text", async () => {
    mockSetSegmentKind.mockRejectedValue(
      new MockBackendApiError(
        `Backend request to /api/v1/jobs/${JOB_ID}/segments/${SEGMENT_ID}/kind failed: 422 {"detail":"Segment is not an automated announcement"}`,
        422,
        "req-0001"
      )
    );

    const response = await patch({ kind: "speech" });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: "Failed to mark segment",
      request_id: "req-0001",
    });
  });

  it("leaves the request id out when the API gave none", async () => {
    mockSetSegmentKind.mockRejectedValue(
      new MockBackendApiError("Backend request failed: 500", 500)
    );

    const response = await patch({ kind: "speech" });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Failed to mark segment" });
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

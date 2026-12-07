import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const { mockDeleteJob, MockBackendApiError } = vi.hoisted(() => {
  class MockBackendApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.name = "BackendApiError";
      this.status = status;
    }
  }
  return { mockDeleteJob: vi.fn(), MockBackendApiError };
});

vi.mock("@/lib/recording/api-client", () => ({
  deleteJob: mockDeleteJob,
  BackendApiError: MockBackendApiError,
}));

function makeRequest() {
  return new NextRequest("http://localhost/api/jobs/job-1", {
    method: "DELETE",
  });
}

const context = { params: Promise.resolve({ jobId: "job-1" }) };

describe("DELETE /api/jobs/[jobId]", () => {
  it("returns 204 on success and forwards jobId + auth", async () => {
    mockDeleteJob.mockResolvedValue(undefined);
    const { DELETE } = await import("@/app/api/jobs/[jobId]/route");

    const response = await DELETE(makeRequest(), context);

    expect(response.status).toBe(204);
    expect(mockDeleteJob).toHaveBeenCalledWith("job-1", { bearerToken: null });
  });

  it("maps a backend 404 to 404", async () => {
    mockDeleteJob.mockRejectedValue(new MockBackendApiError("nope", 404));
    const { DELETE } = await import("@/app/api/jobs/[jobId]/route");

    const response = await DELETE(makeRequest(), context);

    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body).toEqual({ error: expect.any(String) });
  });

  it("maps any other backend error to 502", async () => {
    mockDeleteJob.mockRejectedValue(new Error("boom"));
    const { DELETE } = await import("@/app/api/jobs/[jobId]/route");

    const response = await DELETE(makeRequest(), context);

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({ error: expect.any(String) });
  });
});

describe("DELETE /api/jobs/[jobId] of one day of a hearing", () => {
  it("passes on the API's 403 while days cannot be deleted one at a time", async () => {
    mockDeleteJob.mockRejectedValue(new MockBackendApiError("off", 403));
    const { DELETE } = await import("@/app/api/jobs/[jobId]/route");

    const response = await DELETE(makeRequest(), context);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "This recording cannot be deleted at the moment.",
    });
  });
});

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const { mockListJobs } = vi.hoisted(() => ({ mockListJobs: vi.fn() }));

vi.mock("@/lib/recording/api-client", () => ({
  listJobs: mockListJobs,
}));

async function seedSession(id: string, idToken: string) {
  const { writeSession } = await import("@/lib/auth/session-store");
  await writeSession(id, {
    // The Entra token is never what the API is sent (DIAAT-373): the BenchNotes
    // token the API minted from it is.
    idToken: "entra-id-token",
    appToken: idToken,
    appTokenExpiresAt: Date.now() + 5 * 60 * 1000,
    idTokenExpiresAt: Date.now() + 60 * 60 * 1000,
    user: {
      oid: "oid-1",
      name: "Judge",
      email: "judge@justice.gov.uk",
      roles: [],
    },
    createdAt: Date.now(),
  });
}

function makeRequest(url = "http://localhost/api/jobs") {
  return new NextRequest(url);
}

describe("GET /api/jobs", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it("returns jobs from the backend", async () => {
    mockListJobs.mockResolvedValue({
      jobs: [{ id: "job-1" }],
      total: 1,
      limit: 20,
      offset: 0,
    });
    const { GET } = await import("@/app/api/jobs/route");

    const response = await GET(makeRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.jobs).toEqual([{ id: "job-1" }]);
    expect(body.total).toBe(1);
  });

  it("returns a 502 when the backend call fails", async () => {
    mockListJobs.mockRejectedValue(new Error("backend down"));
    const { GET } = await import("@/app/api/jobs/route");

    const response = await GET(makeRequest());

    expect(response.status).toBe(502);
  });

  it("sends the session's token to listJobs", async () => {
    await seedSession("sess-1", "user-id-token");
    mockListJobs.mockResolvedValue({
      jobs: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    const { GET } = await import("@/app/api/jobs/route");

    await GET(
      new NextRequest("http://localhost/api/jobs", {
        headers: { cookie: "transcribe_session=sess-1" },
      })
    );

    expect(mockListJobs).toHaveBeenCalledWith(undefined, {
      bearerToken: "user-id-token",
    });
  });

  it("passes no token without a session, even with forged Easy Auth headers", async () => {
    mockListJobs.mockResolvedValue({
      jobs: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    const { GET } = await import("@/app/api/jobs/route");

    await GET(
      new NextRequest("http://localhost/api/jobs", {
        headers: {
          "x-ms-token-aad-access-token": "attacker-token",
          "x-ms-client-principal": "base64principal",
        },
      })
    );

    expect(mockListJobs).toHaveBeenCalledWith(undefined, { bearerToken: null });
  });

  // DIAAT-460: whether an upload whose answer never reached the page made a job.
  describe("with ?upload_reference=", () => {
    const reference = "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d";

    it("asks for the job submitted with it as its idempotency key", async () => {
      mockListJobs.mockResolvedValue({
        jobs: [{ id: "job-1", idempotencyKey: reference }],
        total: 1,
        limit: 1,
        offset: 0,
      });
      const { GET } = await import("@/app/api/jobs/route");

      const response = await GET(
        makeRequest(`http://localhost/api/jobs?upload_reference=${reference}`)
      );

      expect(response.status).toBe(200);
      expect((await response.json()).jobs).toEqual([
        { id: "job-1", idempotencyKey: reference },
      ]);
      expect(mockListJobs).toHaveBeenCalledWith(
        { idempotencyKey: reference, limit: 1 },
        { bearerToken: null }
      );
    });

    it.each([
      [
        "a job with another key",
        [{ id: "job-1", idempotencyKey: "another" }],
        1,
      ],
      [
        "a job with no key, as an API from before DIAAT-460 does",
        [{ id: "job-1" }],
        1,
      ],
      ["more than one job", [{ id: "job-1", idempotencyKey: reference }], 2],
    ])("answers 502 when the API lists %s, as one that ignored the filter would", async (_label, jobs, total) => {
      mockListJobs.mockResolvedValue({ jobs, total, limit: 1, offset: 0 });
      const { GET } = await import("@/app/api/jobs/route");

      const response = await GET(
        makeRequest(`http://localhost/api/jobs?upload_reference=${reference}`)
      );

      expect(response.status).toBe(502);
    });

    it.each([
      "",
      "job-1",
      `${reference}x`,
    ])("refuses %j with 400, without asking the API", async (value) => {
      mockListJobs.mockClear();
      const { GET } = await import("@/app/api/jobs/route");

      const response = await GET(
        makeRequest(
          `http://localhost/api/jobs?upload_reference=${encodeURIComponent(value)}`
        )
      );

      expect(response.status).toBe(400);
      expect(mockListJobs).not.toHaveBeenCalled();
    });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  acceptSegment,
  correctSegment,
  correctWordRange,
  colorForSpeaker,
  deleteJob,
  getJob,
  getJobAudio,
  listJobs,
  mergeSegmentWithNext,
  renameSpeaker,
  rollbackSegment,
  rollbackToHistoryEntry,
  BackendApiError,
  SubmitUnconfirmedError,
  submitJob,
  uploadAndSubmit,
  uploadAudio,
} from "@/lib/recording/api-client";
import { bytesOf, sentMultipart, streamOf } from "../multipart";

beforeEach(() => {
  vi.unstubAllGlobals();
});

function mockFetchOnce(
  body: unknown,
  init?: { ok?: boolean; status?: number }
) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const SEGMENT_ID = "seg_00000000000000000000000000000000";

const BACKEND_JOB = {
  job_id: "11111111-1111-1111-1111-111111111111",
  status: "succeeded",
  created_at: "2026-07-01T09:00:00Z",
  updated_at: "2026-07-01T09:30:00Z",
  dialogue_entries: [
    // The backend already labels speakers (e.g. "Speaker 0") via
    // add_speaker_labels before this ever reaches the frontend.
    {
      id: "seg_00000000000000000000000000000000",
      speaker: "Speaker 0",
      text: "Good morning.",
      start_time: 0,
      end_time: 2.5,
    },
    {
      id: "seg_00000000000000000000000000000001",
      speaker: "Speaker 1",
      text: "Good morning, Judge.",
      start_time: 2.5,
      end_time: 5,
    },
  ],
  error_message: null,
  metadata: {
    case_reference: "PA/00001/2026",
    tribunal: "First-tier Tribunal — Immigration and Asylum Chamber",
    audio_file_name: "hearing.wav",
  },
  audio_duration_seconds: 754.2,
  transcription_duration_seconds: 41.8,
  model_identifier: "https://eastus.example.com/models/base/xyz",
  model_display_name: "20240614 Base — en-GB",
};

describe("segment ids", () => {
  it("keeps the API's segment ids rather than numbering segments by position", async () => {
    mockFetchOnce(BACKEND_JOB);
    const job = await getJob(BACKEND_JOB.job_id, null);
    expect(job?.segments?.map((s) => s.id)).toEqual(
      BACKEND_JOB.dialogue_entries.map((e) => e.id)
    );
  });
});

describe("segment calls address the segment by id", () => {
  it.each([
    [
      "correctSegment",
      () => correctSegment(BACKEND_JOB.job_id, SEGMENT_ID, "Hi.", null),
      "",
      "PATCH",
    ],
    [
      "correctWordRange",
      () => correctWordRange(BACKEND_JOB.job_id, SEGMENT_ID, 0, 1, "Hi", null),
      "/words",
      "PATCH",
    ],
    [
      "rollbackSegment",
      () => rollbackSegment(BACKEND_JOB.job_id, SEGMENT_ID, null),
      "/rollback",
      "POST",
    ],
    [
      "rollbackToHistoryEntry",
      () => rollbackToHistoryEntry(BACKEND_JOB.job_id, SEGMENT_ID, 2, null),
      "/history/2/rollback",
      "POST",
    ],
  ])("%s", async (_name, call, path, method) => {
    const fetchMock = mockFetchOnce(BACKEND_JOB);
    await call();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain(
      `/api/v1/jobs/${BACKEND_JOB.job_id}/segments/${SEGMENT_ID}${path}`
    );
    expect(init.method).toBe(method);
  });
});

describe("listJobs", () => {
  it("maps backend jobs to frontend TranscriptionJob shape", async () => {
    mockFetchOnce({ jobs: [BACKEND_JOB], total: 1, limit: 20, offset: 0 });

    const result = await listJobs(undefined, null);

    expect(result.total).toBe(1);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({
      id: BACKEND_JOB.job_id,
      caseReference: "PA/00001/2026",
      tribunal: "First-tier Tribunal — Immigration and Asylum Chamber",
      audioFileName: "hearing.wav",
      status: "COMPLETED",
      progressPercent: 100,
    });
    expect(result.jobs[0].segments).toHaveLength(2);
    expect(result.jobs[0].segments?.[0].speaker).toBe("Speaker 0");
  });

  it("maps run metadata (audio duration, transcription duration, model)", async () => {
    mockFetchOnce({ jobs: [BACKEND_JOB], total: 1, limit: 20, offset: 0 });

    const { jobs } = await listJobs(undefined, null);

    expect(jobs[0].audioDurationSeconds).toBe(754.2);
    expect(jobs[0].transcriptionDurationSeconds).toBe(41.8);
    expect(jobs[0].modelIdentifier).toBe(
      "https://eastus.example.com/models/base/xyz"
    );
    expect(jobs[0].modelDisplayName).toBe("20240614 Base — en-GB");
  });

  it("leaves run metadata undefined when the backend hasn't populated it yet", async () => {
    const pendingJob = {
      ...BACKEND_JOB,
      status: "submitted",
      transcription_duration_seconds: null,
      model_identifier: null,
      model_display_name: null,
    };
    mockFetchOnce({ jobs: [pendingJob], total: 1, limit: 20, offset: 0 });

    const { jobs } = await listJobs(undefined, null);

    expect(jobs[0].audioDurationSeconds).toBe(754.2);
    expect(jobs[0].transcriptionDurationSeconds).toBeUndefined();
    expect(jobs[0].modelIdentifier).toBeUndefined();
    expect(jobs[0].modelDisplayName).toBeUndefined();
  });

  it("sends no Authorization header without a session (no service-key fallback)", async () => {
    const fetchMock = mockFetchOnce({
      jobs: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    await listJobs(undefined, null);

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Authorization).toBeUndefined();
  });
});

describe("rawBackendFetch header assembly", () => {
  const emptyList = { jobs: [], total: 0, limit: 20, offset: 0 };

  it("sends the session's token as the Bearer token", async () => {
    const fetchMock = mockFetchOnce(emptyList);
    await listJobs(undefined, { bearerToken: "user-token" });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Authorization).toBe("Bearer user-token");
  });

  it("sends no Authorization header when the session has no token", async () => {
    const fetchMock = mockFetchOnce(emptyList);
    await listJobs(undefined, { bearerToken: null });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Authorization).toBeUndefined();
  });

  it("passes on the tab's jurisdiction (DIAAT-334)", async () => {
    const fetchMock = mockFetchOnce(emptyList);
    await listJobs(undefined, {
      bearerToken: "user-token",
      jurisdiction: "IAC",
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["X-Jurisdiction"]).toBe("IAC");
  });

  it("names no jurisdiction when the request did not (a server component)", async () => {
    const fetchMock = mockFetchOnce(emptyList);
    await listJobs(undefined, { bearerToken: "user-token" });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["X-Jurisdiction"]).toBeUndefined();
  });

  it("never sends Easy Auth identity headers", async () => {
    const fetchMock = mockFetchOnce(emptyList);
    await listJobs(undefined, { bearerToken: "user-token" });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["x-ms-client-principal"]).toBeUndefined();
    expect(init.headers["x-ms-token-aad-access-token"]).toBeUndefined();
  });
});

describe("getJob", () => {
  it("returns a mapped job when found", async () => {
    mockFetchOnce(BACKEND_JOB);
    const job = await getJob(BACKEND_JOB.job_id, null);
    expect(job?.caseReference).toBe("PA/00001/2026");
  });

  it("always leaves caller undefined (caller_name removed in DIAAT-20)", async () => {
    mockFetchOnce(BACKEND_JOB);
    const job = await getJob(BACKEND_JOB.job_id, null);
    expect(job?.caller).toBeUndefined();
  });

  it("returns null on 404", async () => {
    mockFetchOnce({ detail: "Job not found" }, { ok: false, status: 404 });
    const job = await getJob("unknown", null);
    expect(job).toBeNull();
  });

  it("returns null on 422 (backend rejects non-UUID job ids before lookup)", async () => {
    mockFetchOnce({ detail: "Invalid UUID" }, { ok: false, status: 422 });
    const job = await getJob("not-a-uuid", null);
    expect(job).toBeNull();
  });

  it("does not swallow non-404 errors", async () => {
    mockFetchOnce({ detail: "boom" }, { ok: false, status: 500 });
    await expect(getJob("x", null)).rejects.toThrow();
  });
});

describe("listJobs with an idempotency key (DIAAT-460)", () => {
  it("asks for the job submitted with it", async () => {
    const fetchMock = mockFetchOnce({
      jobs: [],
      total: 0,
      limit: 1,
      offset: 0,
    });

    await listJobs(
      { idempotencyKey: "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d", limit: 1 },
      null
    );

    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe("/api/v1/jobs");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      limit: "1",
      idempotency_key: "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d",
    });
  });

  it("carries the key each job was submitted with, and none from an older API", async () => {
    mockFetchOnce({
      jobs: [
        {
          ...BACKEND_JOB,
          idempotency_key: "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d",
        },
        BACKEND_JOB,
      ],
      total: 2,
      limit: 20,
      offset: 0,
    });

    const { jobs } = await listJobs(undefined, null);

    expect(jobs.map((job) => job.idempotencyKey)).toEqual([
      "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d",
      undefined,
    ]);
  });
});

describe("submitJob", () => {
  it("sends an upload's reference as the idempotency key and the request id (DIAAT-460)", async () => {
    const fetchMock = mockFetchOnce({
      ...BACKEND_JOB,
      status: "pending",
      dialogue_entries: null,
    });
    const reference = "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d";

    await submitJob(
      "https://storage.example.com/audio.wav?sig=abc",
      {
        caseReference: "PA/00002/2026",
        tribunal: "Tribunal",
        audioFileName: "hearing2.wav",
      },
      undefined,
      undefined,
      null,
      {},
      reference
    );

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body).idempotency_key).toBe(reference);
    expect(init.headers).toMatchObject({
      "X-Request-Id": reference,
      "Content-Type": "application/json",
    });
  });

  it("posts audio_url and metadata to the backend", async () => {
    const fetchMock = mockFetchOnce({
      ...BACKEND_JOB,
      status: "pending",
      dialogue_entries: null,
    });

    await submitJob(
      "https://storage.example.com/audio.wav?sig=abc",
      {
        caseReference: "PA/00002/2026",
        tribunal: "Tribunal",
        audioFileName: "hearing2.wav",
      },
      undefined,
      undefined,
      null
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/v1/jobs");
    const body = JSON.parse(init.body);
    expect(body.audio_url).toBe(
      "https://storage.example.com/audio.wav?sig=abc"
    );
    expect(body.metadata.case_reference).toBe("PA/00002/2026");
  });

  it("forwards the audio duration when provided", async () => {
    const fetchMock = mockFetchOnce({
      ...BACKEND_JOB,
      status: "pending",
      dialogue_entries: null,
    });

    await submitJob(
      "https://storage.example.com/audio.wav?sig=abc",
      {
        caseReference: "PA/00002/2026",
        tribunal: "Tribunal",
        audioFileName: "hearing2.wav",
      },
      "uploads/x/hearing2.wav",
      9360,
      null
    );

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.audio_duration_seconds).toBe(9360);
  });

  it("maps the job's progress (DIAAT-435)", async () => {
    mockFetchOnce({
      ...BACKEND_JOB,
      status: "running",
      progress: {
        stage: "transcribing",
        parts_total: 3,
        parts_done: 1,
        submitted_at: "2026-07-15T09:20:00Z",
      },
    });
    const job = await getJob(BACKEND_JOB.job_id, null);
    expect(job?.progress).toEqual({
      stage: "transcribing",
      partsTotal: 3,
      partsDone: 1,
      submittedAt: "2026-07-15T09:20:00Z",
    });
  });

  it("leaves out unknown parts and submission times", async () => {
    mockFetchOnce({
      ...BACKEND_JOB,
      status: "pending",
      progress: {
        stage: "queued",
        parts_total: null,
        parts_done: 0,
        submitted_at: null,
      },
    });
    const job = await getJob(BACKEND_JOB.job_id, null);
    expect(job?.progress).toEqual({ stage: "queued", partsDone: 0 });
  });

  it("has no progress from an API without it, or with a stage it does not know", async () => {
    mockFetchOnce(BACKEND_JOB);
    expect((await getJob(BACKEND_JOB.job_id, null))?.progress).toBeUndefined();
    mockFetchOnce({
      ...BACKEND_JOB,
      progress: { stage: "uploading", parts_total: 1, parts_done: 0 },
    });
    expect((await getJob(BACKEND_JOB.job_id, null))?.progress).toBeUndefined();
  });

  it("maps audio_duration_seconds from the backend onto the job", async () => {
    mockFetchOnce({ ...BACKEND_JOB, audio_duration_seconds: 9360 });
    const job = await getJob(BACKEND_JOB.job_id, null);
    expect(job?.audioDurationSeconds).toBe(9360);
  });
});

describe("uploadAudio", () => {
  it("sends an upload's reference as the request id (DIAAT-460)", async () => {
    const fetchMock = mockFetchOnce({ audio_url: "u", blob_name: "b" });

    await uploadAudio(
      {
        content: streamOf(new TextEncoder().encode("x")),
        size: 1,
        filename: "hearing.wav",
        contentType: "audio/wav",
      },
      null,
      "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d"
    );

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["X-Request-Id"]).toBe(
      "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d"
    );
    expect(init.headers["Content-Type"]).toMatch(/^multipart\/form-data/);
  });

  it("streams the file's bytes to the API as the multipart `file` part", async () => {
    const fetchMock = mockFetchOnce({
      audio_url: "https://storage.example.com/audio.wav?sig=xyz",
      blob_name: "uploads/x/audio.wav",
    });

    const enc = new TextEncoder();
    const result = await uploadAudio(
      {
        content: streamOf(enc.encode("fake-"), enc.encode("bytes")),
        size: 10,
        filename: "hearing.wav",
        contentType: "audio/wav",
      },
      null
    );

    expect(result.audio_url).toBe(
      "https://storage.example.com/audio.wav?sig=xyz"
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/v1/uploads");
    expect(init.method).toBe("POST");
    const form = await sentMultipart(init);
    expect([...form.keys()]).toEqual(["file"]);
    const part = form.get("file") as File;
    expect(part.name).toBe("hearing.wav");
    expect(part.type).toBe("audio/wav");
    expect(await bytesOf(part)).toEqual(Array.from(enc.encode("fake-bytes")));
  });

  it.each([
    ["a double quote", 'R v "Smith".wav'],
    ["non-ASCII characters", "R v Smith – día 2.wav"],
  ])("keeps a filename with %s intact in the part header", async (_l, name) => {
    const fetchMock = mockFetchOnce({ audio_url: "u", blob_name: "b" });

    await uploadAudio(
      {
        content: streamOf(new TextEncoder().encode("x")),
        size: 1,
        filename: name,
        contentType: "audio/wav",
      },
      null
    );

    const form = await sentMultipart(fetchMock.mock.calls[0][1]);
    // Escaped the way FormData itself would send it (a double quote as %22,
    // per the WHATWG encoding), so a standard parser reads the name back.
    expect((form.get("file") as File).name).toBe(name);
  });
});

describe("uploadAndSubmit", () => {
  it("uploads then submits, deriving a case reference from the filename", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: () =>
          Promise.resolve({
            audio_url: "https://storage.example.com/audio.wav?sig=xyz",
            blob_name: "uploads/x/PA_00003_2026.wav",
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: () =>
          Promise.resolve({
            ...BACKEND_JOB,
            status: "pending",
            dialogue_entries: null,
            metadata: { case_reference: "PA/00003/2026" },
          }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const job = await uploadAndSubmit(
      {
        content: streamOf(new TextEncoder().encode("fake-bytes")),
        size: 10,
        filename: "PA_00003_2026.wav",
        contentType: "audio/wav",
      },
      undefined,
      null
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(job.caseReference).toBe("PA/00003/2026");
  });

  // DIAAT-460: when POST /api/v1/jobs gave no answer, or failed on the API's
  // side, the job may have been made all the same, under the reference.
  const stored = {
    ok: true,
    status: 201,
    json: () =>
      Promise.resolve({
        audio_url: "https://storage.example.com/audio.wav?sig=xyz",
        blob_name: "uploads/x/PA_00003_2026.wav",
      }),
  };
  const failedWith = (status: number, body = "") => ({
    ok: false,
    status,
    text: () => Promise.resolve(body),
  });
  const send = (reference?: string) =>
    uploadAndSubmit(
      {
        content: streamOf(new TextEncoder().encode("fake-bytes")),
        size: 10,
        filename: "PA_00003_2026.wav",
        contentType: "audio/wav",
      },
      undefined,
      null,
      {},
      undefined,
      reference
    );
  const REFERENCE = "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d";

  it.each([
    ["no answer", () => Promise.reject(new TypeError("fetch failed"))],
    ["a 500", () => Promise.resolve(failedWith(500))],
    ["a 503", () => Promise.resolve(failedWith(503))],
  ])("cannot tell whether the job was made after %s to its submit", async (_label, submitted) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(stored).mockImplementationOnce(submitted)
    );

    await expect(send(REFERENCE)).rejects.toBeInstanceOf(
      SubmitUnconfirmedError
    );
  });

  it("passes on the API's refusal of the job as it is", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(stored)
        .mockResolvedValueOnce(failedWith(422, '{"detail":"too big"}'))
    );

    const error = await send(REFERENCE).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(BackendApiError);
    expect(error).toMatchObject({ status: 422 });
  });

  it("passes on a failed submit as it is without a reference to find the job by", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(stored)
        .mockResolvedValueOnce(failedWith(500))
    );

    const error = await send().catch((err: unknown) => err);

    expect(error).toBeInstanceOf(BackendApiError);
    expect(error).not.toBeInstanceOf(SubmitUnconfirmedError);
  });
});

describe("getJobAudio", () => {
  it("returns the backend's response as-is for a successful range request", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 206,
      headers: new Headers({ "Content-Range": "bytes 0-9/20" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await getJobAudio("job-1", "bytes=0-9", null);
    expect(response.status).toBe(206);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Range).toBe("bytes=0-9");
  });

  it("forwards a non-2xx status instead of throwing", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 416,
      headers: new Headers({ "Content-Range": "bytes */20" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await getJobAudio("job-1", "bytes=999-1000", null);
    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */20");
  });
});

describe("acceptSegment", () => {
  it("POSTs to the segment accept endpoint and maps the returned job", async () => {
    const fetchMock = mockFetchOnce({
      ...BACKEND_JOB,
      dialogue_entries: [
        {
          speaker: "Speaker 0",
          text: "Good morning.",
          start_time: 0,
          end_time: 2.5,
          confidence: 0.4,
          accepted: true,
          correction_history: [
            {
              timestamp: "2026-07-01T09:31:00Z",
              kind: "accept_all",
              previous_text: "Good morning.",
              new_text: "Good morning.",
            },
          ],
        },
      ],
    });

    const job = await acceptSegment(BACKEND_JOB.job_id, SEGMENT_ID, null);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain(
      `/api/v1/jobs/${BACKEND_JOB.job_id}/segments/${SEGMENT_ID}/accept`
    );
    expect(init.method).toBe("POST");
    // The accepted flag and the accept_all history entry survive the mapping
    // so the UI can distinguish an accept from a real correction (DIAAT-230).
    expect(job.segments?.[0].accepted).toBe(true);
    expect(job.segments?.[0].correctionHistory?.[0].kind).toBe("accept_all");
  });

  it("defaults accepted to false when the backend omits it", async () => {
    mockFetchOnce(BACKEND_JOB);
    const job = await acceptSegment(BACKEND_JOB.job_id, SEGMENT_ID, null);
    expect(job.segments?.[0].accepted).toBe(false);
  });
});

describe("renameSpeaker", () => {
  it("PATCHes the segment speaker endpoint and maps the returned job", async () => {
    const fetchMock = mockFetchOnce({
      ...BACKEND_JOB,
      dialogue_entries: [
        {
          speaker: "Judge Smith",
          text: "Good morning.",
          start_time: 0,
          end_time: 2.5,
        },
      ],
    });

    const job = await renameSpeaker(
      BACKEND_JOB.job_id,
      SEGMENT_ID,
      "Judge Smith",
      true,
      null
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain(
      `/api/v1/jobs/${BACKEND_JOB.job_id}/segments/${SEGMENT_ID}/speaker`
    );
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({
      speaker: "Judge Smith",
      apply_to_all: true,
    });
    expect(job.segments?.[0].speaker).toBe("Judge Smith");
    expect(job.segments?.[0].speakerColor).toBe(colorForSpeaker("Judge Smith"));
  });
});

describe("mergeSegmentWithNext", () => {
  it("POSTs to the segment merge-next endpoint and maps the returned job", async () => {
    const fetchMock = mockFetchOnce({
      ...BACKEND_JOB,
      dialogue_entries: [
        {
          speaker: "Speaker 0",
          text: "Good morning. Please sit.",
          start_time: 0,
          end_time: 6,
          confidence: 0.4,
        },
      ],
    });

    const job = await mergeSegmentWithNext(
      BACKEND_JOB.job_id,
      SEGMENT_ID,
      "seg_00000000000000000000000000000001",
      null
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain(
      `/api/v1/jobs/${BACKEND_JOB.job_id}/segments/${SEGMENT_ID}/merge-next`
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      next_segment_id: "seg_00000000000000000000000000000001",
    });
    expect(job.segments).toHaveLength(1);
    expect(job.segments?.[0].text).toBe("Good morning. Please sit.");
    expect(job.segments?.[0].duration).toBe(6);
  });
});

describe("deleteJob", () => {
  it("issues a DELETE to the job endpoint and resolves on 204", async () => {
    const fetchMock = mockFetchOnce(null, { ok: true, status: 204 });

    await expect(deleteJob("job-1", null)).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/v1/jobs/job-1");
    expect(init.method).toBe("DELETE");
  });

  it("throws BackendApiError with the status on failure", async () => {
    mockFetchOnce({ detail: "nope" }, { ok: false, status: 404 });

    await expect(deleteJob("job-1", null)).rejects.toMatchObject({
      name: "BackendApiError",
      status: 404,
    });
  });

  // The API's error bodies carry the request_id it logged the failure under
  // (transcribe-api's runtime/exception_handlers.py).
  it("carries the API's request_id on the BackendApiError", async () => {
    mockFetchOnce(
      { detail: "Internal Server Error", request_id: "req-123" },
      { ok: false, status: 500 }
    );

    await expect(deleteJob("job-1", null)).rejects.toMatchObject({
      status: 500,
      requestId: "req-123",
    });
  });

  it.each([
    ["a body without one", { detail: "nope" }],
    ["a non-string one", { request_id: 42 }],
    ["an empty one", { request_id: "" }],
    ["a JSON body that is not an object", null],
  ])("leaves requestId undefined for %s", async (_label, body) => {
    mockFetchOnce(body, { ok: false, status: 500 });

    const err = await deleteJob("job-1", null).catch((e) => e);

    expect(err).toMatchObject({ name: "BackendApiError", status: 500 });
    expect(err.requestId).toBeUndefined();
  });

  it("leaves requestId undefined for a body that is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        text: () => Promise.resolve("<html>Bad Gateway</html>"),
      })
    );

    const err = await deleteJob("job-1", null).catch((e) => e);

    expect(err).toMatchObject({ name: "BackendApiError", status: 502 });
    expect(err.requestId).toBeUndefined();
  });
});

describe("alternatives mapping (DIAAT-233)", () => {
  it("maps snake_case nBest alternatives onto the segment", async () => {
    mockFetchOnce({
      ...BACKEND_JOB,
      dialogue_entries: [
        {
          speaker: "Speaker 0",
          text: "Hello world.",
          start_time: 0,
          end_time: 2.5,
          alternatives: [
            {
              start_word_index: 0,
              end_word_index: 1,
              candidates: [
                {
                  text: "Hello world.",
                  confidence: 0.564,
                  lexical: "hello world",
                },
                { text: "hello worm", confidence: 0.5, lexical: "hello worm" },
                { text: "hello word", confidence: null, lexical: null },
              ],
            },
          ],
        },
      ],
    });

    const job = await getJob(BACKEND_JOB.job_id, null);
    const alternatives = job?.segments?.[0].alternatives;
    expect(alternatives).toHaveLength(1);
    expect(alternatives?.[0].startWordIndex).toBe(0);
    expect(alternatives?.[0].endWordIndex).toBe(1);
    expect(alternatives?.[0].candidates.map((c) => c.text)).toEqual([
      "Hello world.",
      "hello worm",
      "hello word",
    ]);
    // A null backend confidence/lexical becomes undefined, never 0/"".
    expect(alternatives?.[0].candidates[2].confidence).toBeUndefined();
    expect(alternatives?.[0].candidates[2].lexical).toBeUndefined();
  });

  it("carries a missing word-range through as undefined indices", async () => {
    mockFetchOnce({
      ...BACKEND_JOB,
      dialogue_entries: [
        {
          speaker: "Speaker 0",
          text: "Hello world.",
          start_time: 0,
          end_time: 2.5,
          alternatives: [
            {
              start_word_index: null,
              end_word_index: null,
              candidates: [{ text: "Hello world." }, { text: "hello worm" }],
            },
          ],
        },
      ],
    });

    const job = await getJob(BACKEND_JOB.job_id, null);
    const group = job?.segments?.[0].alternatives?.[0];
    expect(group?.startWordIndex).toBeUndefined();
    expect(group?.endWordIndex).toBeUndefined();
  });

  it("leaves alternatives undefined when the backend omits them", async () => {
    mockFetchOnce(BACKEND_JOB);
    const job = await getJob(BACKEND_JOB.job_id, null);
    expect(job?.segments?.[0].alternatives).toBeUndefined();
  });
});

describe("colorForSpeaker", () => {
  it("is deterministic for the same speaker id", () => {
    expect(colorForSpeaker("0")).toBe(colorForSpeaker("0"));
  });

  it("returns a value from the fixed palette", () => {
    const color = colorForSpeaker("3");
    expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

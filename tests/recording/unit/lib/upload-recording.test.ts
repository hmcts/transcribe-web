import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_ANSWER, SIGNED_OUT } from "@/lib/recording/upload-failure";
import {
  findUploadedJob,
  RecordingUploadError,
  uploadRecording,
} from "@/lib/recording/upload-recording";

// DIAAT-460: the upload's reference and length go with the recording; a
// failure says what to tell the judge; and the page can ask whether an upload
// whose answer never came made a job after all.

const REFERENCE = "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d";

const file = () => new File(["bytes"], "hearing.mp3", { type: "audio/mpeg" });

function answer(status: number, body: () => Promise<unknown>) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: status >= 200 && status < 300,
    status,
    json: body,
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("uploadRecording", () => {
  it("sends the upload's reference and the length the page read", async () => {
    const fetchMock = answer(201, async () => ({ job: { id: "job-1" } }));

    const job = await uploadRecording(file(), {
      reference: REFERENCE,
      durationSeconds: 61.5,
    });

    expect(job).toEqual({ id: "job-1" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/upload");
    expect(init?.headers).toMatchObject({
      "X-Upload-Reference": REFERENCE,
      "X-Audio-Duration-Seconds": "61.5",
    });
  });

  it("sends neither without them", async () => {
    const fetchMock = answer(201, async () => ({ job: { id: "job-1" } }));

    await uploadRecording(file());

    const headers = fetchMock.mock.calls[0][1]?.headers as Record<
      string,
      string
    >;
    expect(Object.keys(headers)).not.toContain("X-Upload-Reference");
    expect(Object.keys(headers)).not.toContain("X-Audio-Duration-Seconds");
  });

  it("cannot tell whether the recording arrived when the request got no answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch"))
    );

    const error = await uploadRecording(file()).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(RecordingUploadError);
    expect(error).toMatchObject({ failure: NO_ANSWER, status: undefined });
  });

  it("cannot tell from an error page that is not the route's", async () => {
    answer(502, () => Promise.reject(new SyntaxError("not JSON")));

    await expect(uploadRecording(file())).rejects.toMatchObject({
      failure: NO_ANSWER,
      status: 502,
    });
  });

  it("cannot tell from a success that is not the route's", async () => {
    answer(200, async () => ({ signedIn: true }));

    await expect(uploadRecording(file())).rejects.toMatchObject({
      failure: NO_ANSWER,
      status: 200,
    });
  });

  it("says what the route's answer means, with its status", async () => {
    answer(401, async () => ({ error: "Not signed in" }));

    await expect(uploadRecording(file())).rejects.toMatchObject({
      failure: SIGNED_OUT,
      status: 401,
      message: SIGNED_OUT.message,
    });
  });

  it("leaves a refusal about who the user is to the access notice", async () => {
    answer(409, async () => ({ detail: { code: "context_changed" } }));

    await expect(uploadRecording(file())).rejects.toMatchObject({
      failure: null,
      status: 409,
    });
  });
});

describe("findUploadedJob", () => {
  it("asks /api/jobs, uncached, for the job the upload with the reference made", async () => {
    const fetchMock = answer(200, async () => ({
      jobs: [{ id: "job-1" }],
      total: 1,
    }));

    const lookups = new AbortController();

    expect(await findUploadedJob(REFERENCE, lookups.signal)).toEqual({
      id: "job-1",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/jobs?upload_reference=${REFERENCE}`);
    expect(init).toMatchObject({ cache: "no-store" });
    expect(init?.signal).toBe(lookups.signal);
  });

  it("answers null while it made none", async () => {
    answer(200, async () => ({ jobs: [], total: 0 }));

    expect(await findUploadedJob(REFERENCE)).toBeNull();
  });

  it("throws when it could not ask", async () => {
    answer(502, async () => ({ error: "Failed to load transcription jobs" }));

    await expect(findUploadedJob(REFERENCE)).rejects.toThrow("502");
  });
});

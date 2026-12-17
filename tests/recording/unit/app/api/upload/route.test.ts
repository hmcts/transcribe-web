import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bytesOf, consumeBody, sentMultipart } from "../../../multipart";

// The browser sends the audio as the raw request body, with its metadata in
// headers: Front Door's WAF (DRS 2.1) blocks multipart/form-data from the
// browser, and raw audio too unless it is sent as exactly
// application/octet-stream (lib/recording/upload-contract.ts). This route builds the multipart request to the API itself, inside
// the cluster, streaming the body through. These tests drive it with a real
// Request and assert on what reaches the backend at the fetch boundary; the
// fetch mock reads a streamed body as a real fetch would.

const BACKEND = "http://localhost:8001";
// The API's MAX_UPLOAD_BYTES setting (DIAAT-408): 1 GiB unless MAX_UPLOAD_BYTES says otherwise.
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;

const BACKEND_JOB = {
  job_id: "11111111-1111-1111-1111-111111111111",
  status: "pending",
  created_at: "2026-10-23T09:00:00Z",
  updated_at: null,
  dialogue_entries: null,
  accuracy: null,
  needs_review: null,
  error_message: null,
  metadata: {
    case_reference: "PA/05217/2025",
    audio_file_name: "PA_05217_2025.wav",
  },
  audio_duration_seconds: 9360.5,
  transcription_duration_seconds: null,
  model_identifier: null,
  model_display_name: null,
};

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
// What each streamed request body turned out to be, by URL.
let sent: Map<string, Uint8Array<ArrayBuffer>>;

function backendOk() {
  sent = new Map();
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = await consumeBody(init);
    if (body) sent.set(url, body);
    if (url === `${BACKEND}/api/v1/uploads`) {
      return Promise.resolve(
        jsonResponse(
          {
            audio_url: "https://storage.example.com/uploads/u/x.wav",
            blob_name: "uploads/u/x.wav",
          },
          201
        )
      );
    }
    if (url === `${BACKEND}/api/v1/jobs`) {
      return Promise.resolve(jsonResponse(BACKEND_JOB, 201));
    }
    return Promise.reject(new Error(`unexpected fetch ${url}`));
  });
  vi.stubGlobal("fetch", fetchMock);
}

function uploadsCall() {
  return fetchMock.mock.calls.find(
    ([url]) => url === `${BACKEND}/api/v1/uploads`
  ) as [string, RequestInit] | undefined;
}

// The multipart body sent to POST /api/v1/uploads, parsed.
async function sentUpload(): Promise<FormData> {
  const call = uploadsCall();
  expect(call).toBeDefined();
  const [url, init] = call as [string, RequestInit];
  return sentMultipart(init, sent.get(url));
}

function jobsCall() {
  return fetchMock.mock.calls.find(
    ([url]) => url === `${BACKEND}/api/v1/jobs`
  ) as [string, RequestInit] | undefined;
}

const AUDIO = new TextEncoder().encode("RIFF....WAVEfmt fake audio bytes");

function uploadRequest(
  body: Uint8Array<ArrayBuffer>,
  headers: Record<string, string | undefined> = {}
): NextRequest {
  const defaults: Record<string, string> = {
    "content-type": "application/octet-stream",
    "x-upload-content-type": "audio/wav",
    "x-upload-filename": "PA_05217_2025.wav",
    "x-upload-size": String(body.length),
  };
  const merged = new Headers();
  for (const [k, v] of Object.entries({ ...defaults, ...headers })) {
    if (v !== undefined) merged.set(k, v);
  }
  return new Request("http://localhost/api/upload", {
    method: "POST",
    body,
    headers: merged,
  }) as unknown as NextRequest;
}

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

describe("POST /api/upload", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    backendOk();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("sends the raw body to the API as the multipart `file` part, then submits the job", async () => {
    await seedSession("sess-up", "user-id-token");
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        cookie: "transcribe_session=sess-up",
        "x-audio-duration-seconds": "9360.5",
      })
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.job.id).toBe(BACKEND_JOB.job_id);
    expect(body.job.caseReference).toBe("PA/05217/2025");

    const upload = uploadsCall();
    expect(upload).toBeDefined();
    const [, uploadInit] = upload as [string, RequestInit];
    expect(uploadInit.method).toBe("POST");
    expect((uploadInit.headers as Record<string, string>).Authorization).toBe(
      "Bearer user-id-token"
    );
    const form = await sentUpload();
    expect([...form.keys()]).toEqual(["file"]);
    const part = form.get("file") as File;
    expect(part.name).toBe("PA_05217_2025.wav");
    expect(part.type).toBe("audio/wav");
    expect(await bytesOf(part)).toEqual(Array.from(AUDIO));

    const jobs = jobsCall();
    expect(jobs).toBeDefined();
    const [, jobsInit] = jobs as [string, RequestInit];
    expect((jobsInit.headers as Record<string, string>).Authorization).toBe(
      "Bearer user-id-token"
    );
    expect(JSON.parse(jobsInit.body as string)).toEqual({
      audio_url: "https://storage.example.com/uploads/u/x.wav",
      blob_name: "uploads/u/x.wav",
      audio_duration_seconds: 9360.5,
      metadata: {
        case_reference: "PA/05217/2025",
        tribunal: "First-tier Tribunal — Immigration and Asylum Chamber",
        audio_file_name: "PA_05217_2025.wav",
      },
    });
  });

  // DIAAT-460: the page's reference for the upload, the same on every try of
  // it, so that a retry whose first answer was lost makes no second job.
  it("sends the upload's reference as the API's request id on both calls, and as the job's idempotency key", async () => {
    const reference = "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d";
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, { "x-upload-reference": reference })
    );

    expect(response.status).toBe(201);
    const [, uploadInit] = uploadsCall() as [string, RequestInit];
    expect((uploadInit.headers as Record<string, string>)["X-Request-Id"]).toBe(
      reference
    );
    const [, jobsInit] = jobsCall() as [string, RequestInit];
    expect((jobsInit.headers as Record<string, string>)["X-Request-Id"]).toBe(
      reference
    );
    expect(JSON.parse(jobsInit.body as string).idempotency_key).toBe(reference);
  });

  it("says it cannot tell whether the recording was added when its job's submit got no answer", async () => {
    const reference = "3f2a9c1b-7d4e-4b8a-9c2d-1e5f6a7b8c9d";
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      await consumeBody(init);
      if (url === `${BACKEND}/api/v1/uploads`) {
        return jsonResponse(
          {
            audio_url: "https://storage.example.com/uploads/u/x.wav",
            blob_name: "uploads/u/x.wav",
          },
          201
        );
      }
      throw new TypeError("fetch failed");
    });
    const { POST } = await import("@/app/api/upload/route");
    const { SUBMIT_UNCONFIRMED_ERROR } = await import(
      "@/lib/recording/upload-contract"
    );

    const response = await POST(
      uploadRequest(AUDIO, { "x-upload-reference": reference })
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: SUBMIT_UNCONFIRMED_ERROR });
  });

  it("checks the reference with the other headers, before the body", async () => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-upload-reference": "ref-1",
        "content-type": "multipart/form-data",
      })
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends neither without a reference", async () => {
    const { POST } = await import("@/app/api/upload/route");

    await POST(uploadRequest(AUDIO));

    const [, uploadInit] = uploadsCall() as [string, RequestInit];
    expect(Object.keys(uploadInit.headers as object)).not.toContain(
      "X-Request-Id"
    );
    const [, jobsInit] = jobsCall() as [string, RequestInit];
    expect(Object.keys(jobsInit.headers as object)).not.toContain(
      "X-Request-Id"
    );
    expect(Object.keys(JSON.parse(jobsInit.body as string))).not.toContain(
      "idempotency_key"
    );
  });

  it("decodes a URL-encoded filename", async () => {
    const { POST } = await import("@/app/api/upload/route");
    const name = "R v Smith & O'Brien – day 2.m4a";

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-upload-content-type": "audio/mp4",
        "x-upload-filename": encodeURIComponent(name),
      })
    );

    expect(response.status).toBe(201);
    const form = await sentUpload();
    const part = form.get("file") as File;
    expect(part.name).toBe(name);
    expect(part.type).toBe("audio/mp4");
  });

  // The API accepts .mp3 .wav .mp4 .m4a .ogg .flac (_ALLOWED_AUDIO_EXTENSIONS
  // in transcribe-api's routes_recording.py).
  it.each([
    ["hearing.mp3", "audio/mpeg"],
    ["hearing.wav", "audio/wav"],
    ["hearing.mp4", "audio/mp4"],
    ["hearing.m4a", "audio/mp4"],
    ["hearing.ogg", "audio/ogg"],
    ["HEARING.FLAC", "audio/flac"],
  ])("forwards %s as %s when the browser declares no type", async (filename, type) => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-upload-filename": filename,
        "x-upload-content-type": "",
      })
    );

    expect(response.status).toBe(201);
    const part = (await sentUpload()).get("file") as File;
    expect(part.name).toBe(filename);
    expect(part.type).toBe(type);
  });

  it("treats a declared application/octet-stream as no declared type", async () => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-upload-content-type": "application/octet-stream",
      })
    );

    expect(response.status).toBe(201);
    const part = (await sentUpload()).get("file") as File;
    expect(part.type).toBe("audio/wav");
  });

  it("relies on the extension when the declared type header is absent", async () => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, { "x-upload-content-type": undefined })
    );

    expect(response.status).toBe(201);
    const part = (await sentUpload()).get("file") as File;
    expect(part.type).toBe("audio/wav");
  });

  // What browsers and operating systems really report for these files.
  it.each([
    ["hearing.mp3", "audio/mp3", "audio/mp3"],
    ["hearing.wav", "audio/x-wav", "audio/x-wav"],
    ["hearing.wav", "audio/wave", "audio/wave"],
    ["hearing.mp4", "video/mp4", "video/mp4"],
    ["hearing.m4a", "audio/x-m4a", "audio/x-m4a"],
    ["hearing.ogg", "audio/ogg; codecs=opus", "audio/ogg"],
    ["hearing.flac", "audio/x-flac", "audio/x-flac"],
    ["hearing.wav", "Audio/WAV", "audio/wav"],
  ])("accepts %s declared as %s, forwarding %s", async (filename, declared, forwarded) => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-upload-filename": filename,
        "x-upload-content-type": declared,
      })
    );

    expect(response.status).toBe(201);
    const part = (await sentUpload()).get("file") as File;
    expect(part.type).toBe(forwarded);
  });

  // Front Door's WAF lets a raw upload body through only with exactly this
  // Content-Type; anything else would be blocked there, so is refused here
  // too, and the browser's Content-Type is never taken as the file's type.
  describe("rejects any Content-Type but application/octet-stream with 415, without calling the API", () => {
    it.each([
      ["audio/mpeg", "audio/mpeg"],
      ["audio/wav", "audio/wav"],
      ["multipart/form-data", "multipart/form-data; boundary=----x"],
      ["text/plain", "text/plain"],
      ["with parameters", "application/octet-stream; charset=binary"],
      ["missing", undefined],
    ])("%s", async (_label, contentType) => {
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { "content-type": contentType })
      );

      expect(response.status).toBe(415);
      expect((await response.json()).error).toEqual(expect.any(String));
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("rejects a file type the API does not take with 400, without calling the API", () => {
    it.each([
      ["a disallowed extension", "hearing.exe", ""],
      ["a text file", "notes.txt", "text/plain"],
      ["no extension", "hearing", "audio/wav"],
      ["a dotfile name", ".wav", "audio/wav"],
      ["a disallowed declared type", "hearing.wav", "text/html"],
      ["a declared type of another audio format", "hearing.wav", "audio/mpeg"],
      ["an unsupported audio format", "hearing.aac", "audio/aac"],
      ["a malformed declared type", "hearing.wav", "audio/wav, text/html"],
    ])("%s", async (_label, filename, declared) => {
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, {
          "x-upload-filename": filename,
          "x-upload-content-type": declared,
        })
      );

      expect(response.status).toBe(400);
      expect((await response.json()).error).toEqual(expect.any(String));
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it("forwards a body over Next's 10 MB proxy limit intact", async () => {
    // The proxy, which would cut it off, does not run on this route
    // (tests/recording/unit/upload-body-limit.test.ts); this is the
    // handler's half: a large body reaches the API byte for byte.
    const big = new Uint8Array(12 * 1024 * 1024);
    for (let i = 0; i < big.length; i++) big[i] = i % 251;
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(uploadRequest(big));

    expect(response.status).toBe(201);
    const form = await sentUpload();
    const part = form.get("file") as File;
    expect(part.size).toBe(big.length);
    const sent = new Uint8Array(await part.arrayBuffer());
    expect(sent.every((b, i) => b === i % 251)).toBe(true);
  });

  it.each([
    ["not a number", "not-a-number"],
    ["partially numeric", "123abc"],
    ["negative", "-5"],
    ["zero", "0"],
    ["empty", ""],
  ])("omits a %s duration rather than rejecting the upload", async (_l, v) => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, { "x-audio-duration-seconds": v })
    );

    expect(response.status).toBe(201);
    const sent = JSON.parse(jobsCall()?.[1].body as string);
    expect(sent).not.toHaveProperty("audio_duration_seconds");
  });

  it("sends no Authorization header without a session, ignoring forged Easy Auth headers", async () => {
    const { POST } = await import("@/app/api/upload/route");

    await POST(
      uploadRequest(AUDIO, {
        authorization: "Bearer attacker-token",
        "x-ms-token-aad-access-token": "attacker-token",
        "x-ms-client-principal": "base64principal",
      })
    );

    const headers = uploadsCall()?.[1].headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(headers.authorization).toBeUndefined();
  });

  describe("rejects bad metadata with 400 without calling the API", () => {
    it.each([
      ["missing filename", { "x-upload-filename": undefined }],
      ["blank filename", { "x-upload-filename": "%20%20" }],
      [
        "malformed percent-encoding",
        { "x-upload-filename": "bad%E0%A4%A.wav" },
      ],
      ["a path separator", { "x-upload-filename": "..%2Fetc%2Fpasswd.wav" }],
      ["a backslash", { "x-upload-filename": "C%3A%5Ca.wav" }],
      ["a control character", { "x-upload-filename": "a%0Ab.wav" }],
      [
        "an over-long filename",
        { "x-upload-filename": `${"a".repeat(252)}.wav` },
      ],
      ["missing size", { "x-upload-size": undefined }],
      ["non-integer size", { "x-upload-size": "12.5" }],
      ["non-numeric size", { "x-upload-size": "12abc" }],
      ["a reference that is not a UUID", { "x-upload-reference": "ref-1" }],
    ])("%s", async (_label, headers) => {
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO, headers));

      expect(response.status).toBe(400);
      expect((await response.json()).error).toEqual(expect.any(String));
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("an empty body", async () => {
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(new Uint8Array(0)));

      expect(response.status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("rejects oversized or truncated bodies with 413", () => {
    it("a declared size over the limit, without calling the API", async () => {
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { "x-upload-size": String(MAX_UPLOAD_BYTES + 1) })
      );

      expect(response.status).toBe(413);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("says what the limit is and to save long recordings as MP3 or M4A", async () => {
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { "x-upload-size": String(MAX_UPLOAD_BYTES + 1) })
      );

      const { error } = await response.json();
      expect(error).toContain("1 GB");
      expect(error).toContain("MP3 or M4A");
    });

    it("the limit is 1 GiB: a declared size of exactly that goes on to the API", async () => {
      // Declaring the size does not make the body that long (a 1 GiB body is
      // not worth building here), so the stream's own check then refuses
      // AUDIO as short. What shows the size was accepted is that the API
      // was reached, which one byte more never is (above).
      const { POST } = await import("@/app/api/upload/route");

      await POST(
        uploadRequest(AUDIO, { "x-upload-size": String(MAX_UPLOAD_BYTES) })
      );

      expect(uploadsCall()).toBeDefined();
    });

    // DIAAT-408: the limit is the MAX_UPLOAD_BYTES environment variable, read when the upload is handled.
    it("the limit follows MAX_UPLOAD_BYTES, and the message names it", async () => {
      vi.stubEnv("MAX_UPLOAD_BYTES", String(4 * 1024 * 1024 * 1024));
      const { POST } = await import("@/app/api/upload/route");

      // Over 1 GiB but under the configured 4 GiB: the API is reached.
      await POST(
        uploadRequest(AUDIO, { "x-upload-size": String(MAX_UPLOAD_BYTES + 1) })
      );
      expect(uploadsCall()).toBeDefined();

      fetchMock.mockClear();
      const over = await POST(
        uploadRequest(AUDIO, {
          "x-upload-size": String(4 * 1024 * 1024 * 1024 + 1),
        })
      );
      expect(over.status).toBe(413);
      expect((await over.json()).error).toContain("the limit is 4 GB");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("a lower MAX_UPLOAD_BYTES refuses what 1 GiB would allow", async () => {
      vi.stubEnv("MAX_UPLOAD_BYTES", String(512 * 1024 * 1024));
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { "x-upload-size": String(600 * 1024 * 1024) })
      );

      expect(response.status).toBe(413);
      expect((await response.json()).error).toContain("the limit is 512 MB");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("a MAX_UPLOAD_BYTES that is not a positive whole number means 1 GiB", async () => {
      for (const bad of ["", "abc", "0", "-5", "1.5", "10GB"]) {
        vi.stubEnv("MAX_UPLOAD_BYTES", bad);
        fetchMock.mockClear();
        const { POST } = await import("@/app/api/upload/route");

        const response = await POST(
          uploadRequest(AUDIO, {
            "x-upload-size": String(MAX_UPLOAD_BYTES + 1),
          })
        );

        expect(response.status, bad).toBe(413);
        expect((await response.json()).error).toContain("the limit is 1 GB");
      }
    });

    // The body is streamed to the API as it arrives, so a size mismatch is
    // only found while it is being sent. The upload is then aborted (its
    // body stream errors, so fetch fails) and no job is submitted.
    it("a body longer than its declared size", async () => {
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { "x-upload-size": String(AUDIO.length - 1) })
      );

      expect(response.status).toBe(413);
      expect(sent.has(`${BACKEND}/api/v1/uploads`)).toBe(false);
      expect(jobsCall()).toBeUndefined();
    });

    it("a body shorter than its declared size (cut off on the way in)", async () => {
      // A truncated raw body would otherwise be stored as a silently
      // shortened recording.
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { "x-upload-size": String(AUDIO.length + 100) })
      );

      expect(response.status).toBe(413);
      expect(sent.has(`${BACKEND}/api/v1/uploads`)).toBe(false);
      expect(jobsCall()).toBeUndefined();
    });
  });

  it("answers 401 without a session on a PR preview, as the proxy does there", async () => {
    vi.stubEnv("AUTH_ENABLED", "false");
    vi.stubEnv("PREVIEW_USER_SIGN_IN", "true");
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(uploadRequest(AUDIO));

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("with login enabled (AUTH_ENABLED=true)", () => {
    // The proxy does not run on this route (proxy.ts), so the route gives
    // the 401 the proxy gives other /api/* requests without a session.
    it("answers 401 without a session, without calling the API", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("answers 401 for a session cookie with no session behind it", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { cookie: "transcribe_session=unknown" })
      );

      expect(response.status).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("uploads with a session", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      await seedSession("sess-auth", "user-id-token");
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(
        uploadRequest(AUDIO, { cookie: "transcribe_session=sess-auth" })
      );

      expect(response.status).toBe(201);
      const headers = uploadsCall()?.[1].headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer user-id-token");
    });
  });

  // Every API failure is logged here with the API's whole error; the
  // browser gets only a fixed message and the API's request_id, to find it
  // in the logs by.
  describe("maps upstream failures", () => {
    function jobsFail(status: number, body: unknown) {
      fetchMock.mockImplementation((url: string) =>
        Promise.resolve(
          url === `${BACKEND}/api/v1/uploads`
            ? jsonResponse({ audio_url: "u", blob_name: "b" }, 201)
            : jsonResponse(body, status)
        )
      );
    }

    it("a rejected upload (500) to 502, without submitting a job", async () => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(jsonResponse({ detail: "boom" }, 500))
      );
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(502);
      expect(jobsCall()).toBeUndefined();
    });

    // transcribe-api answers 503 when it cannot submit the job to Speech.
    it("503 (unavailable) to 503, saying to try again", async () => {
      jobsFail(503, {
        detail: "Speech batch submission failed: upstream timeout",
        request_id: "req-503",
      });
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error:
          "The transcription service is temporarily unavailable. Please try again.",
        request_id: "req-503",
      });
    });

    it.each([
      ["a server error (500)", 500],
      ["not implemented (501)", 501],
      ["a gateway timeout (504)", 504],
    ])("%s to 502", async (_label, status) => {
      jobsFail(status, {
        detail: "Internal Server Error",
        request_id: "req-5xx",
      });
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({
        error: "Failed to submit audio for transcription",
        request_id: "req-5xx",
      });
    });

    it.each([
      ["a bad request (400)", 400],
      ["unauthenticated (401)", 401],
      ["forbidden (403)", 403],
      ["too large (413)", 413],
      ["a validation error (422)", 422],
      ["rate limited (429)", 429],
    ])("%s to the same status", async (_label, status) => {
      jobsFail(status, {
        detail: [{ loc: ["body", "audio_url"], msg: "internal detail" }],
        request_id: "req-4xx",
      });
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        error: "Failed to submit audio for transcription",
        request_id: "req-4xx",
      });
    });

    // DIAAT-408: the API measures the decoded audio and refuses one over 4
    // hours. Its message says how long the recording is and what the limit is,
    // and is written for the user: it reaches the browser as `error`, with
    // the API's status.
    it("a recording over the duration limit (422) with the API's message", async () => {
      const detail =
        "The recording is 4 hours 12 minutes long. Recordings can be at most 4 hours.";
      fetchMock.mockImplementation(() =>
        Promise.resolve(jsonResponse({ detail, request_id: "req-long" }, 422))
      );
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        error: detail,
        request_id: "req-long",
      });
      expect(jobsCall()).toBeUndefined();
    });

    it("an audio file over the API's size limit (413) with the API's message", async () => {
      const detail =
        "The audio file is too large (the limit is 1 GB). Uncompressed audio such as WAV is much larger for the same length: save long recordings as MP3 or M4A.";
      fetchMock.mockImplementation(() =>
        Promise.resolve(jsonResponse({ detail, request_id: "req-big" }, 413))
      );
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({
        error: detail,
        request_id: "req-big",
      });
      expect(jobsCall()).toBeUndefined();
    });

    it("an undecodable audio file (422) with the API's message", async () => {
      const detail =
        "The audio file could not be decoded. It may be corrupt or in an unsupported format.";
      fetchMock.mockImplementation(() =>
        Promise.resolve(jsonResponse({ detail, request_id: "req-bad" }, 422))
      );
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe(detail);
    });

    it("a 422 from the upload that is a validation error keeps the fixed message", async () => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(
          jsonResponse(
            {
              detail: [{ loc: ["body", "file"], msg: "internal detail" }],
              request_id: "req-val",
            },
            422
          )
        )
      );
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        error: "Failed to submit audio for transcription",
        request_id: "req-val",
      });
    });

    it("a 422 from submitting the job keeps the fixed message, whatever its detail", async () => {
      // Only the upload step's refusals are written for the user.
      jobsFail(422, {
        detail: "blob_name does not belong to this user",
        request_id: "req-job",
      });
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({
        error: "Failed to submit audio for transcription",
        request_id: "req-job",
      });
    });

    it("a failure without a request_id, without one", async () => {
      jobsFail(500, "<html>Internal Server Error</html>");
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({
        error: "Failed to submit audio for transcription",
      });
    });

    it("an unreachable API to 502", async () => {
      fetchMock.mockRejectedValue(new TypeError("fetch failed"));
      const { POST } = await import("@/app/api/upload/route");

      const response = await POST(uploadRequest(AUDIO));

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({
        error: "Failed to submit audio for transcription",
      });
    });
  });
});

// The recording page asks for the size limit so that it can refuse a file that is
// too large before sending it (the browser keeps sending a body after the server
// has answered 413, so a file over the limit was refused only after all of it had
// been uploaded).
describe("GET /api/upload", () => {
  const getRequest = (headers: Record<string, string> = {}) =>
    new Request("http://localhost/api/upload", {
      method: "GET",
      headers,
    }) as unknown as NextRequest;

  beforeEach(() => {
    vi.unstubAllGlobals();
    backendOk();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("answers the size limit, 1 GiB unless MAX_UPLOAD_BYTES says otherwise", async () => {
    const { GET } = await import("@/app/api/upload/route");

    const response = await GET(getRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      max_upload_bytes: MAX_UPLOAD_BYTES,
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("follows MAX_UPLOAD_BYTES, the number the POST refuses by", async () => {
    vi.stubEnv("MAX_UPLOAD_BYTES", String(512 * 1024 * 1024));
    const { GET } = await import("@/app/api/upload/route");

    expect(await (await GET(getRequest())).json()).toEqual({
      max_upload_bytes: 512 * 1024 * 1024,
    });
  });

  it("answers 1 GiB for a MAX_UPLOAD_BYTES that is not a positive whole number", async () => {
    const { GET } = await import("@/app/api/upload/route");
    for (const bad of ["", "abc", "0", "-5", "1.5", "12abc"]) {
      vi.stubEnv("MAX_UPLOAD_BYTES", bad);
      expect(await (await GET(getRequest())).json()).toEqual({
        max_upload_bytes: MAX_UPLOAD_BYTES,
      });
    }
  });

  it("answers 401 without a session when login is enabled", async () => {
    vi.stubEnv("AUTH_ENABLED", "true");
    const { GET } = await import("@/app/api/upload/route");

    const response = await GET(getRequest());

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers with a session when login is enabled", async () => {
    vi.stubEnv("AUTH_ENABLED", "true");
    await seedSession("sess-limit", "user-id-token");
    const { GET } = await import("@/app/api/upload/route");

    const response = await GET(
      getRequest({ cookie: "transcribe_session=sess-limit" })
    );

    expect(response.status).toBe(200);
  });
});

// DIAAT-428: a recording added to a hearing goes through this same route (the
// only path Front Door's WAF lets a raw body through to), with the hearing and
// the day's date in headers.
describe("POST /api/upload to a hearing", () => {
  const HEARING_ID = "22222222-2222-2222-2222-222222222222";

  beforeEach(() => {
    vi.unstubAllGlobals();
    backendOk();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function submitted() {
    const [, init] = jobsCall() as [string, RequestInit];
    return JSON.parse(init.body as string);
  }

  it("submits the job to the hearing, on the date given", async () => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-hearing-id": HEARING_ID,
        "x-hearing-date": "2026-11-12",
      })
    );

    expect(response.status).toBe(201);
    expect(submitted()).toMatchObject({
      hearing_id: HEARING_ID,
      hearing_date: "2026-11-12",
    });
  });

  it("sends a date without a hearing, for a new hearing", async () => {
    const { POST } = await import("@/app/api/upload/route");

    await POST(uploadRequest(AUDIO, { "x-hearing-date": "2026-11-12" }));

    const body = submitted();
    expect(body.hearing_date).toBe("2026-11-12");
    expect(body).not.toHaveProperty("hearing_id");
  });

  it.each([
    ["a hearing id that is not a UUID", { "x-hearing-id": "../jobs" }],
    ["a date that is not YYYY-MM-DD", { "x-hearing-date": "12/11/2026" }],
    ["a date that does not exist", { "x-hearing-date": "2026-02-30" }],
  ])("refuses %s (400) without calling the API", async (_label, headers) => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(uploadRequest(AUDIO, headers));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [404, "This hearing no longer exists. Reload the page."],
    [
      403,
      "Recordings cannot be added to a hearing at the moment. Upload it as a new recording instead.",
    ],
  ])("says why the API refused to add to the hearing (%i)", async (status, error) => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url === `${BACKEND}/api/v1/uploads`
          ? jsonResponse({ audio_url: "u", blob_name: "b" }, 201)
          : jsonResponse({ detail: "x", request_id: "req-h" }, status)
      )
    );
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, { "x-hearing-id": HEARING_ID })
    );

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error, request_id: "req-h" });
  });
});

// DIAAT-459: a new hearing's case reference, as the judge typed it.
describe("POST /api/upload with a case reference", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    backendOk();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function submittedMetadata() {
    const [, init] = jobsCall() as [string, RequestInit];
    return JSON.parse(init.body as string).metadata;
  }

  it("submits the reference typed, decoded, less the spaces at its ends", async () => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-case-reference": encodeURIComponent("  Llys – 1234567/2024 (Ail) "),
      })
    );

    expect(response.status).toBe(201);
    expect(submittedMetadata()).toEqual({
      case_reference: "Llys – 1234567/2024 (Ail)",
      tribunal: "First-tier Tribunal — Immigration and Asylum Chamber",
      audio_file_name: "PA_05217_2025.wav",
    });
  });

  it("makes one from the file's name without it, as before a judge could type one", async () => {
    const { POST } = await import("@/app/api/upload/route");
    const name =
      "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4";

    await POST(
      uploadRequest(AUDIO, {
        "x-upload-content-type": "video/mp4",
        "x-upload-filename": encodeURIComponent(name),
      })
    );

    expect(submittedMetadata().case_reference).toBe(
      "audiostream0000/ABC1-000-1234567-2024/2026-12-01-14.05.30.000-UTC/0"
    );
  });

  it.each([
    ["none", "", "Enter a case reference"],
    ["only spaces", "%20%20", "Enter a case reference"],
    [
      "over 200 characters",
      "x".repeat(201),
      "Case reference must be 200 characters or fewer",
    ],
    [
      "a line break",
      "PA%2F1%0A2026",
      "Case reference must be one line of text, without tabs or hidden characters",
    ],
    ["a broken encoding", "%E0%A4%A", "Invalid X-Case-Reference header"],
  ])("refuses %s (400) without calling the API", async (_label, header, error) => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, { "x-case-reference": header })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses one for a recording added to a hearing (400) without calling the API", async () => {
    const { POST } = await import("@/app/api/upload/route");

    const response = await POST(
      uploadRequest(AUDIO, {
        "x-hearing-id": "22222222-2222-2222-2222-222222222222",
        "x-case-reference": "PA%2F1%2F2026",
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Send X-Case-Reference or X-Hearing-Id, not both",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

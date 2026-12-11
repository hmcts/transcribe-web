import { act, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import useAudioUpload, {
  isApiProxyUpload,
} from "@/components/audio/upload/use-audio-upload";
import { reportXhrRefusal } from "@/lib/access/refusals";
import { track } from "@/lib/analytics";
import { apiClient } from "@/lib/api-client";
import { browserFailures } from "@/lib/browser-failures";
import {
  recentFailedCalls,
  watchFailedCalls,
} from "@/lib/feedback/failed-calls";
import { audioBackupDB } from "@/lib/indexeddb-backup";
import { setTabContext } from "@/lib/jurisdiction-session";

vi.mock("@/lib/api-client", () => ({
  apiClient: { getUploadUrl: vi.fn(), getToken: vi.fn() },
}));
vi.mock("@/lib/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics")>()),
  track: vi.fn(),
}));
vi.mock("@/lib/browser-failures", () => ({
  browserFailures: { transferFailed: vi.fn() },
}));
vi.mock("@/lib/indexeddb-backup", () => ({
  audioBackupDB: { deleteAudioBackup: vi.fn() },
}));
vi.mock("@/lib/access/refusals", () => ({ reportXhrRefusal: vi.fn() }));

type UrlAnswer = Awaited<ReturnType<typeof apiClient.getUploadUrl>>;

const FIRST_URL = {
  upload_url: "https://store.example/audio/first.webm?sig=one",
  user_upload_s3_file_key: "uploads/first.webm",
};
const SECOND_URL = {
  upload_url: "https://store.example/audio/second.webm?sig=two",
  user_upload_s3_file_key: "uploads/second.webm",
};
const URL_FETCH_FAILED =
  "Failed to initialize upload. Please refresh the page or check your connection.";
const REQUEST_ID = "3f2a9c1b-0d4e-4f6a-9b8c-7d6e5f4a3b2c";

class FakeXhr {
  static sent: FakeXhr[] = [];
  static answer: (xhr: FakeXhr) => void = (xhr) => xhr.respond(201);

  method = "";
  url = "";
  body: unknown = null;
  timeout = 0;
  status = 0;
  statusText = "";
  requestHeaders: Record<string, string> = {};
  responseHeaders: Record<string, string> = {};
  private listeners: Record<string, () => void> = {};
  private onProgress: ((event: ProgressEvent) => void) | null = null;
  upload = {
    addEventListener: (
      _type: string,
      listener: (event: ProgressEvent) => void
    ) => {
      this.onProgress = listener;
    },
  };

  addEventListener(type: string, listener: () => void) {
    this.listeners[type] = listener;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.requestHeaders[name] = value;
  }
  getResponseHeader(name: string) {
    return this.responseHeaders[name] ?? null;
  }
  send(body: unknown) {
    this.body = body;
    FakeXhr.sent.push(this);
    FakeXhr.answer(this);
  }
  progress(loaded: number, total: number, lengthComputable = true) {
    this.onProgress?.({ loaded, total, lengthComputable } as ProgressEvent);
  }
  respond(
    status: number,
    statusText = "",
    responseHeaders: Record<string, string> = {}
  ) {
    this.status = status;
    this.statusText = statusText;
    this.responseHeaders = responseHeaders;
    this.listeners.load?.();
  }
  fail(event: "error" | "timeout") {
    this.listeners[event]?.();
  }
}

const recording = () => new Blob(["synthetic audio"], { type: "audio/webm" });

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function renderReady(...urls: (typeof FIRST_URL)[]) {
  const answers = urls.length > 0 ? urls : [FIRST_URL, SECOND_URL];
  vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
    data: answers.at(-1),
  } as UrlAnswer);
  for (const data of answers.slice(0, -1)) {
    vi.mocked(apiClient.getUploadUrl).mockResolvedValueOnce({
      data,
    } as UrlAnswer);
  }
  const setIsProcessingTranscription = vi.fn();
  const hook = renderHook(() =>
    useAudioUpload({ setIsProcessingTranscription })
  );
  await settle();
  return { ...hook, setIsProcessingTranscription };
}

const quietErrors = () =>
  vi.spyOn(console, "error").mockImplementation(() => undefined);

async function upload(
  result: { current: ReturnType<typeof useAudioUpload> },
  blob: Blob,
  backupId?: string | null
) {
  await act(async () => {
    const done = result.current.startTranscription(blob, backupId);
    await vi.advanceTimersByTimeAsync(5000);
    await done;
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  vi.stubGlobal("MediaRecorder", {
    isTypeSupported: (type: string) => type === "audio/webm",
  });
  FakeXhr.sent = [];
  FakeXhr.answer = (xhr) => xhr.respond(201);
  vi.mocked(apiClient.getUploadUrl).mockReset();
  vi.mocked(apiClient.getToken).mockReset().mockResolvedValue("token-123");
  vi.mocked(audioBackupDB.deleteAudioBackup)
    .mockReset()
    .mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setTabContext(null);
});

describe("isApiProxyUpload", () => {
  it("knows the API's own upload route from a storage URL", () => {
    expect(isApiProxyUpload("/api/upload-audio?key=k1")).toBe(true);
    expect(isApiProxyUpload("https://store.example/api/upload-audio-x")).toBe(
      false
    );
    expect(isApiProxyUpload(FIRST_URL.upload_url)).toBe(false);
  });

  it("treats a URL it cannot read as not the API's", () => {
    expect(isApiProxyUpload("http://[")).toBe(false);
  });
});

describe("useAudioUpload: the upload URL fetched on mount", () => {
  it("asks for a URL for the recorder's format, then is ready", async () => {
    const { result } = await renderReady(FIRST_URL);

    expect(apiClient.getUploadUrl).toHaveBeenCalledExactlyOnceWith("webm");
    expect(result.current.isUploadUrlReady).toBe(true);
    expect(result.current.uploadError).toBeNull();
    expect(result.current.errorDetails).toEqual({
      requestId: null,
      statusCode: null,
      userUploadKey: "uploads/first.webm",
      duration: null,
    });
    expect(result.current.processingStatus).toBe("idle");
  });

  it("asks for an MP4 URL where the recorder records MP4", async () => {
    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: (type: string) => type === "audio/mp4",
    });

    await renderReady(FIRST_URL);

    expect(apiClient.getUploadUrl).toHaveBeenCalledExactlyOnceWith("mp4");
  });

  it("keeps no upload key when the answer names none", async () => {
    vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
      data: { upload_url: FIRST_URL.upload_url },
    } as UrlAnswer);
    const { result } = renderHook(() =>
      useAudioUpload({ setIsProcessingTranscription: vi.fn() })
    );
    await settle();

    expect(result.current.isUploadUrlReady).toBe(true);
    expect(result.current.errorDetails.userUploadKey).toBeNull();
  });

  it("asks three times, a second apart, then says the upload cannot start", async () => {
    quietErrors();
    vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
      error: "Service unavailable",
    });
    const { result } = renderHook(() =>
      useAudioUpload({ setIsProcessingTranscription: vi.fn() })
    );

    await settle(999);
    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(1);
    await settle(1);
    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(2);
    expect(result.current.uploadError).toBeNull();
    await settle(1000);
    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(3);
    await settle(5000);

    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(3);
    expect(result.current.isUploadUrlReady).toBe(false);
    expect(result.current.uploadError).toBe(URL_FETCH_FAILED);
  });

  it("tries again a second after the request throws, and is ready when that works", async () => {
    quietErrors();
    vi.mocked(apiClient.getUploadUrl)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ data: FIRST_URL });
    const { result } = renderHook(() =>
      useAudioUpload({ setIsProcessingTranscription: vi.fn() })
    );

    await settle(999);
    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(1);
    await settle(1);

    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(2);
    expect(result.current.isUploadUrlReady).toBe(true);
    expect(result.current.uploadError).toBeNull();
  });

  it("gives up after three requests that all throw", async () => {
    quietErrors();
    vi.mocked(apiClient.getUploadUrl).mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() =>
      useAudioUpload({ setIsProcessingTranscription: vi.fn() })
    );

    await settle(10_000);

    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(3);
    expect(result.current.isUploadUrlReady).toBe(false);
    expect(result.current.uploadError).toBe(URL_FETCH_FAILED);
  });

  it("counts an answer with neither a URL nor an error as a failed attempt", async () => {
    quietErrors();
    vi.mocked(apiClient.getUploadUrl).mockResolvedValue({});
    const { result } = renderHook(() =>
      useAudioUpload({ setIsProcessingTranscription: vi.fn() })
    );

    await settle();

    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(3);
    expect(result.current.uploadError).toBe(URL_FETCH_FAILED);
  });
});

describe("useAudioUpload: startTranscription", () => {
  it("PUTs the recording to the upload URL with the token, then asks for a fresh URL", async () => {
    const { result } = await renderReady();
    const blob = recording();

    await upload(result, blob, "backup-1");

    expect(FakeXhr.sent).toHaveLength(1);
    const [xhr] = FakeXhr.sent;
    expect(xhr.method).toBe("PUT");
    expect(xhr.url).toBe(FIRST_URL.upload_url);
    expect(xhr.body).toBe(blob);
    expect(xhr.timeout).toBe(300_000);
    expect(xhr.requestHeaders).toEqual({
      Authorization: "Bearer token-123",
      "x-ms-blob-type": "BlockBlob",
    });
    expect(result.current.processingStatus).toBe("transcribing");
    expect(result.current.currentBlobPath).toBe("uploads/first.webm");
    expect(track).toHaveBeenCalledExactlyOnceWith("transcription_started", {
      file_type: "audio/webm",
      source: "recording",
      retry_attempt: 1,
      blob_path: "uploads/first.webm",
    });
    expect(audioBackupDB.deleteAudioBackup).toHaveBeenCalledExactlyOnceWith(
      "backup-1"
    );
    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(2);
    expect(result.current.isUploadUrlReady).toBe(true);
    expect(result.current.errorDetails.userUploadKey).toBe(
      "uploads/second.webm"
    );
    expect(result.current.uploadError).toBeNull();
    expect(browserFailures.transferFailed).not.toHaveBeenCalled();
  });

  it("uses the fresh URL for the next upload, as each URL is single-use", async () => {
    const { result } = await renderReady(FIRST_URL, SECOND_URL, FIRST_URL);

    await upload(result, recording());
    await upload(result, recording());

    expect(FakeXhr.sent.map((xhr) => xhr.url)).toEqual([
      FIRST_URL.upload_url,
      SECOND_URL.upload_url,
    ]);
    expect(result.current.currentBlobPath).toBe("uploads/second.webm");
  });

  it("names a chosen file as an upload rather than a recording", async () => {
    const { result } = await renderReady();
    const file = new File(["synthetic audio"], "hearing.mp3", {
      type: "audio/mpeg",
    });

    await upload(result, file);

    expect(track).toHaveBeenCalledWith("transcription_started", {
      file_type: "audio/mpeg",
      source: "upload",
      retry_attempt: 1,
      blob_path: "uploads/first.webm",
    });
  });

  it("sends no Authorization header when there is no token", async () => {
    vi.mocked(apiClient.getToken).mockResolvedValue(null);
    const { result } = await renderReady();

    await upload(result, recording());

    expect(FakeXhr.sent[0].requestHeaders).toEqual({
      "x-ms-blob-type": "BlockBlob",
    });
  });

  it("names the tab's jurisdiction and role on the API's upload route (DIAAT-334)", async () => {
    setTabContext({ jurisdiction: "ET", role: "Judge" });
    const { result } = await renderReady({
      upload_url: "/api/upload-audio?key=k1",
      user_upload_s3_file_key: "uploads/k1.webm",
    });

    await upload(result, recording());

    expect(FakeXhr.sent[0].requestHeaders).toMatchObject({
      "X-Jurisdiction": "ET",
      "X-Role": "Judge",
    });
  });

  it("sends no jurisdiction straight to storage, whose CORS rules would refuse it", async () => {
    setTabContext({ jurisdiction: "ET", role: "Judge" });
    const { result } = await renderReady();

    await upload(result, recording());

    expect(FakeXhr.sent[0].requestHeaders["X-Jurisdiction"]).toBeUndefined();
    expect(FakeXhr.sent[0].requestHeaders["X-Role"]).toBeUndefined();
  });

  it("shows upload progress as a whole percentage", async () => {
    let pending: FakeXhr | undefined;
    FakeXhr.answer = (xhr) => {
      pending = xhr;
    };
    const { result } = await renderReady();

    let done: Promise<void> = Promise.resolve();
    await act(async () => {
      done = result.current.startTranscription(recording());
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.processingStatus).toEqual({
      state: "uploading",
      progress: 0,
    });

    act(() => pending?.progress(2, 3));
    expect(result.current.processingStatus).toEqual({
      state: "uploading",
      progress: 67,
    });
    act(() => pending?.progress(1, 3, false));
    expect(result.current.processingStatus).toEqual({
      state: "uploading",
      progress: 67,
    });

    await act(async () => {
      pending?.respond(201);
      await done;
    });
    expect(result.current.processingStatus).toBe("transcribing");
  });

  it("tries once more a second after a failure, saying so, and clears that on success", async () => {
    quietErrors();
    const attempts: FakeXhr[] = [];
    FakeXhr.answer = (xhr) => {
      attempts.push(xhr);
      if (attempts.length === 1) xhr.respond(500, "Internal Server Error");
    };
    const { result } = await renderReady();

    let done: Promise<void> = Promise.resolve();
    await act(async () => {
      done = result.current.startTranscription(recording());
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(attempts).toHaveLength(1);
    expect(result.current.uploadError).toBeNull();

    await settle(1);
    expect(attempts).toHaveLength(2);
    expect(result.current.uploadError).toBe(
      "Retrying upload (attempt 2 of 2)..."
    );

    await act(async () => {
      attempts[1].respond(201);
      await done;
    });
    expect(result.current.uploadError).toBeNull();
    expect(result.current.processingStatus).toBe("transcribing");
    expect(track).toHaveBeenCalledExactlyOnceWith(
      "transcription_started",
      expect.objectContaining({ retry_attempt: 2 })
    );
    expect(browserFailures.transferFailed).not.toHaveBeenCalled();
  });

  it("after two refusals shows the error with its status and request ID, and goes back to idle", async () => {
    quietErrors();
    FakeXhr.answer = (xhr) =>
      xhr.respond(503, "Service Unavailable", { "x-request-id": "req-503" });
    const { result, setIsProcessingTranscription } = await renderReady();
    const blob = recording();

    await upload(result, blob, "backup-2");

    expect(FakeXhr.sent).toHaveLength(2);
    expect(reportXhrRefusal).toHaveBeenCalledTimes(2);
    expect(reportXhrRefusal).toHaveBeenCalledWith(FakeXhr.sent[1]);
    expect(result.current.uploadError).toBe(
      "Upload failed with status 503: Service Unavailable"
    );
    expect(result.current.errorDetails).toEqual({
      requestId: "req-503",
      statusCode: 503,
      userUploadKey: "uploads/first.webm",
      duration: null,
    });
    expect(browserFailures.transferFailed).toHaveBeenCalledExactlyOnceWith({
      code: "http.503",
      status: 503,
      file: blob,
      attempt: 2,
    });
    expect(setIsProcessingTranscription).toHaveBeenCalledExactlyOnceWith(false);
    expect(result.current.processingStatus).toBe("idle");
    expect(audioBackupDB.deleteAudioBackup).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
    expect(apiClient.getUploadUrl).toHaveBeenCalledTimes(1);
  });

  it("reports storage's own request ID when the API's is missing", async () => {
    quietErrors();
    FakeXhr.answer = (xhr) =>
      xhr.respond(403, "Forbidden", { "x-ms-request-id": "storage-req-9" });
    const { result } = await renderReady();

    await upload(result, recording());

    expect(result.current.errorDetails.requestId).toBe("storage-req-9");
    expect(result.current.errorDetails.statusCode).toBe(403);
  });

  it("reports no request ID when neither service sent one", async () => {
    quietErrors();
    FakeXhr.answer = (xhr) => xhr.respond(400, "Bad Request");
    const { result } = await renderReady();

    await upload(result, recording());

    expect(result.current.errorDetails.requestId).toBeNull();
    expect(result.current.errorDetails.statusCode).toBe(400);
  });

  it.each([
    [
      "a network error",
      "error",
      "Network error during upload",
      "upload.network",
    ],
    ["a timeout", "timeout", "Upload timed out", "upload.timeout"],
  ] as const)("reports %s with its own message and code", async (_name, event, message, code) => {
    quietErrors();
    FakeXhr.answer = (xhr) => xhr.fail(event);
    const { result } = await renderReady();
    const blob = recording();

    await upload(result, blob);

    expect(result.current.uploadError).toBe(message);
    expect(result.current.errorDetails.statusCode).toBeNull();
    expect(browserFailures.transferFailed).toHaveBeenCalledExactlyOnceWith({
      code,
      status: undefined,
      file: blob,
      attempt: 2,
    });
    expect(reportXhrRefusal).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an error status, with the request ID it answered with",
      (xhr: FakeXhr) =>
        xhr.respond(503, "Service Unavailable", { "x-request-id": REQUEST_ID }),
      503,
      REQUEST_ID,
    ],
    ["a network error", (xhr: FakeXhr) => xhr.fail("error"), null, null],
    ["a timeout", (xhr: FakeXhr) => xhr.fail("timeout"), null, null],
  ] as const)("keeps each failed upload to the API for a feedback report: %s", async (_name, answer, status, requestId) => {
    quietErrors();
    onTestFinished(watchFailedCalls());
    FakeXhr.answer = answer;
    const { result } = await renderReady({
      upload_url: "/api/upload-audio?key=k1",
      user_upload_s3_file_key: "uploads/k1.webm",
    });

    await upload(result, recording());

    const failed = {
      method: "PUT",
      route: "/api/upload-audio",
      status,
      request_id: requestId,
    };
    expect(recentFailedCalls()).toMatchObject([failed, failed]);
  });

  it("keeps no failed upload straight to storage, another site", async () => {
    quietErrors();
    onTestFinished(watchFailedCalls());
    FakeXhr.answer = (xhr) => xhr.respond(503, "Service Unavailable");
    const { result } = await renderReady();

    await upload(result, recording());

    expect(FakeXhr.sent).toHaveLength(2);
    expect(recentFailedCalls()).toEqual([]);
  });

  it("refuses to upload when no URL could be fetched", async () => {
    quietErrors();
    vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
      error: "Service unavailable",
    });
    const { result } = renderHook(() =>
      useAudioUpload({ setIsProcessingTranscription: vi.fn() })
    );
    await settle(5000);
    const blob = recording();

    await upload(result, blob);

    expect(FakeXhr.sent).toHaveLength(0);
    expect(result.current.uploadError).toBe(
      "Upload URL not available. This should not happen."
    );
    expect(browserFailures.transferFailed).toHaveBeenCalledExactlyOnceWith({
      code: "upload.url_unavailable",
      status: undefined,
      file: blob,
      attempt: 2,
    });
  });

  it("drops a used URL when no fresh one can be fetched, so the next upload is refused", async () => {
    quietErrors();
    vi.mocked(apiClient.getUploadUrl)
      .mockResolvedValueOnce({ data: FIRST_URL })
      .mockResolvedValue({ error: "Service unavailable" });
    const { result } = renderHook(() =>
      useAudioUpload({ setIsProcessingTranscription: vi.fn() })
    );
    await settle();

    await act(async () => {
      const done = result.current.startTranscription(recording());
      await vi.advanceTimersByTimeAsync(5000);
      await done;
    });
    expect(result.current.uploadError).toBeNull();
    expect(result.current.isUploadUrlReady).toBe(false);

    await upload(result, recording());

    expect(FakeXhr.sent).toHaveLength(1);
    expect(result.current.uploadError).toBe(
      "Upload URL not available. This should not happen."
    );
  });

  it("reports an unknown error when the token lookup fails with something other than an Error", async () => {
    quietErrors();
    vi.mocked(apiClient.getToken).mockRejectedValue("token store unavailable");
    const { result } = await renderReady();
    const blob = recording();

    await upload(result, blob);

    expect(result.current.uploadError).toBe("Unknown error");
    expect(browserFailures.transferFailed).toHaveBeenCalledExactlyOnceWith({
      code: "upload.error",
      status: undefined,
      file: blob,
      attempt: 2,
    });
  });

  it("shows a general message for an error that has none of its own", async () => {
    quietErrors();
    vi.mocked(apiClient.getToken).mockRejectedValue(new Error(""));
    const { result } = await renderReady();

    await upload(result, recording());

    expect(result.current.uploadError).toBe(
      "Error occurred while transcribing"
    );
  });

  it("still succeeds when the backup cannot be deleted afterwards", async () => {
    quietErrors();
    vi.mocked(audioBackupDB.deleteAudioBackup).mockRejectedValue(
      new Error("quota")
    );
    const { result } = await renderReady();

    await upload(result, recording(), "backup-3");

    expect(audioBackupDB.deleteAudioBackup).toHaveBeenCalledWith("backup-3");
    expect(result.current.uploadError).toBeNull();
    expect(result.current.processingStatus).toBe("transcribing");
    expect(browserFailures.transferFailed).not.toHaveBeenCalled();
  });

  it("deletes no backup when there is none", async () => {
    const { result } = await renderReady();

    await upload(result, recording());

    expect(audioBackupDB.deleteAudioBackup).not.toHaveBeenCalled();
  });
});

describe("useAudioUpload: handleRecordingStop", () => {
  it("keeps the recording, uploads it and deletes its backup", async () => {
    let pending: FakeXhr | undefined;
    FakeXhr.answer = (xhr) => {
      pending = xhr;
    };
    const { result } = await renderReady();
    const blob = recording();

    await act(async () => {
      result.current.handleRecordingStop(blob, "backup-4");
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.audioBlob).toBe(blob);
    expect(result.current.currentBackupId).toBe("backup-4");
    expect(result.current.processingStatus).toEqual({
      state: "uploading",
      progress: 0,
    });

    await act(async () => {
      pending?.respond(201);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(audioBackupDB.deleteAudioBackup).toHaveBeenCalledExactlyOnceWith(
      "backup-4"
    );
    expect(result.current.currentBackupId).toBeNull();
    expect(result.current.processingStatus).toBe("transcribing");
  });

  it("keeps the backup of a recording whose upload failed", async () => {
    quietErrors();
    FakeXhr.answer = (xhr) => xhr.respond(500, "Internal Server Error");
    const { result } = await renderReady();

    await act(async () => {
      result.current.handleRecordingStop(recording(), "backup-5");
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(result.current.currentBackupId).toBe("backup-5");
    expect(audioBackupDB.deleteAudioBackup).not.toHaveBeenCalled();
    expect(result.current.processingStatus).toBe("idle");
  });

  it("uploads a recording that has no backup without remembering one", async () => {
    const { result } = await renderReady();
    const blob = recording();

    await act(async () => {
      result.current.handleRecordingStop(blob);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.audioBlob).toBe(blob);
    expect(result.current.currentBackupId).toBeNull();
    expect(FakeXhr.sent).toHaveLength(1);
    expect(audioBackupDB.deleteAudioBackup).not.toHaveBeenCalled();
  });

  it("goes back to idle when the recording produced nothing", async () => {
    const { result } = await renderReady();
    act(() => result.current.setProcessingStatus("recording"));

    act(() => result.current.handleRecordingStop(null, "backup-6"));

    expect(result.current.processingStatus).toBe("idle");
    expect(result.current.audioBlob).toBeNull();
    expect(result.current.currentBackupId).toBeNull();
    expect(FakeXhr.sent).toHaveLength(0);
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import BackupUploader from "@/components/audio/upload/backup-uploader";
import { apiClient } from "@/lib/api-client";
import {
  recentFailedCalls,
  watchFailedCalls,
} from "@/lib/feedback/failed-calls";
import { setTabContext } from "@/lib/jurisdiction-session";

// DIAAT-334: retrying an upload from a backup names the tab's jurisdiction, as the
// first upload does: the API checks its upload key against it.

vi.mock("@/lib/api-client", () => ({
  apiClient: { getUploadUrl: vi.fn(), getToken: vi.fn() },
}));
vi.mock("@/lib/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics")>()),
  track: vi.fn(),
}));
vi.mock("@/lib/indexeddb-backup", () => ({
  audioBackupDB: { deleteAudioBackup: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ setIsProcessingTranscription: vi.fn() }),
}));
vi.mock("@/components/audio/processing/processing-loader", () => ({
  default: () => <p>Processing</p>,
}));

class FakeXhr {
  static last: FakeXhr;
  static answer: (xhr: FakeXhr) => void = (xhr) => xhr.respond(201);
  headers: Record<string, string> = {};
  responseHeaders: Record<string, string> = {};
  upload = { addEventListener: vi.fn() };
  status = 0;
  private listeners: Record<string, () => void> = {};
  constructor() {
    FakeXhr.last = this;
  }
  addEventListener(event: string, listener: () => void) {
    this.listeners[event] = listener;
  }
  open = vi.fn();
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  getResponseHeader(name: string) {
    return this.responseHeaders[name] ?? null;
  }
  send() {
    FakeXhr.answer(this);
  }
  respond(status: number, responseHeaders: Record<string, string> = {}) {
    this.status = status;
    this.responseHeaders = responseHeaders;
    this.listeners.load?.();
  }
  fail(event: "error" | "timeout") {
    this.listeners[event]?.();
  }
}

const REQUEST_ID = "3f2a9c1b-0d4e-4f6a-9b8c-7d6e5f4a3b2c";

const backup = {
  id: "b1",
  blob: new Blob(["audio"], { type: "audio/webm" }),
  fileName: "hearing.webm",
  timestamp: 0,
  mimeType: "audio/webm",
  jurisdiction: "ET",
};

async function retryWith(uploadUrl: string): Promise<FakeXhr> {
  vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
    data: { upload_url: uploadUrl },
  } as Awaited<ReturnType<typeof apiClient.getUploadUrl>>);
  vi.mocked(apiClient.getToken).mockResolvedValue("token");
  const onUploadSuccess = vi.fn();
  render(
    <BackupUploader backup={backup} onClose={vi.fn()} onUploadSuccess={onUploadSuccess} />
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Retry Upload" }));
  await waitFor(() => expect(onUploadSuccess).toHaveBeenCalled());
  return FakeXhr.last;
}

describe("BackupUploader", () => {
  beforeEach(() => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    FakeXhr.answer = (xhr) => xhr.respond(201);
    setTabContext({ jurisdiction: "ET", role: "Judge" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setTabContext(null);
  });

  it("names the tab's jurisdiction on the API's upload route", async () => {
    const xhr = await retryWith("/api/upload-audio?key=k1");
    expect(xhr.headers["X-Jurisdiction"]).toBe("ET");
  });

  it("sends no jurisdiction header straight to storage", async () => {
    const xhr = await retryWith("https://store.blob.core.windows.net/audio/k1?sig=x");
    expect(xhr.headers["X-Jurisdiction"]).toBeUndefined();
  });

  it.each([
    [
      "an error status, with the request ID it answered with",
      (xhr: FakeXhr) => xhr.respond(500, { "x-request-id": REQUEST_ID }),
      500,
      REQUEST_ID,
      "Failed to upload file to Azure Storage",
    ],
    [
      "a network error",
      (xhr: FakeXhr) => xhr.fail("error"),
      null,
      null,
      "Network error during upload",
    ],
    [
      "a timeout",
      (xhr: FakeXhr) => xhr.fail("timeout"),
      null,
      null,
      "Upload timed out",
    ],
  ] as const)("keeps a failed retry to the API for a feedback report: %s", async (_name, answer, status, requestId, message) => {
    onTestFinished(watchFailedCalls());
    FakeXhr.answer = answer;
    vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
      data: { upload_url: "/api/upload-audio?key=k1" },
    } as Awaited<ReturnType<typeof apiClient.getUploadUrl>>);
    vi.mocked(apiClient.getToken).mockResolvedValue("token");
    render(
      <BackupUploader
        backup={backup}
        onClose={vi.fn()}
        onUploadSuccess={vi.fn()}
      />
    );
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Retry Upload" }));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(recentFailedCalls()).toMatchObject([
      {
        method: "PUT",
        route: "/api/upload-audio",
        status,
        request_id: requestId,
      },
    ]);
  });

  it("keeps no failed retry straight to storage, and reads none of its headers", async () => {
    onTestFinished(watchFailedCalls());
    const read = vi.spyOn(FakeXhr.prototype, "getResponseHeader");
    onTestFinished(() => read.mockRestore());
    FakeXhr.answer = (xhr) => xhr.respond(503, { "x-request-id": REQUEST_ID });
    vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
      data: { upload_url: "https://store.blob.core.windows.net/audio/k1?sig=x" },
    } as Awaited<ReturnType<typeof apiClient.getUploadUrl>>);
    vi.mocked(apiClient.getToken).mockResolvedValue("token");
    render(
      <BackupUploader
        backup={backup}
        onClose={vi.fn()}
        onUploadSuccess={vi.fn()}
      />
    );
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Retry Upload" }));

    expect(
      await screen.findByText("Failed to upload file to Azure Storage")
    ).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    expect(recentFailedCalls()).toEqual([]);
  });

  it("returns to the Decisions page it was opened from (DIAAT-400)", async () => {
    const onClose = vi.fn();
    render(<BackupUploader backup={backup} onClose={onClose} onUploadSuccess={vi.fn()} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Return to Decisions" }));
    expect(onClose).toHaveBeenCalled();
  });
});

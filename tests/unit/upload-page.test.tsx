import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UploadPage from "@/app/upload/page";
import type { ContentDisplayProps } from "@/components/audio/upload/types";
import { apiClient } from "@/lib/api-client";
import { DECISIONS_HREF } from "@/lib/navigation";

const push = vi.fn();
const replace = vi.fn();
const setIsProcessingTranscription = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
vi.mock("@/providers/runtime-flags", () => ({
  useRuntimeFlags: () => ({
    redesignManageLoaded: true,
    named: { redesign_add_recording: true },
  }),
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ setIsProcessingTranscription }),
}));
vi.mock("@/lib/api-client", () => ({
  apiClient: { getUploadUrl: vi.fn(), getToken: vi.fn() },
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/browser-failures", () => ({
  browserFailures: { transferFailed: vi.fn() },
}));
vi.mock("@/lib/indexeddb-backup", () => ({
  audioBackupDB: { deleteAudioBackup: vi.fn() },
}));
vi.mock("@/lib/access/refusals", () => ({ reportXhrRefusal: vi.fn() }));
vi.mock("@/components/audio/upload/content-display", () => ({
  default: ({
    onClose,
    onRecordingStop,
    processingStatus,
  }: ContentDisplayProps) => (
    <div>
      <p>{`Status: ${typeof processingStatus === "string" ? processingStatus : processingStatus.state}`}</p>
      <button type="button" onClick={onClose}>
        Close
      </button>
      <button
        type="button"
        onClick={() =>
          onRecordingStop(
            new File(["a".repeat(2048)], "hearing.webm", {
              type: "audio/webm",
            }),
            "backup-7"
          )
        }
      >
        Upload file
      </button>
    </div>
  ),
}));

class RefusingXhr {
  static requestId: string | null = "req-503";
  status = 503;
  statusText = "Service Unavailable";
  upload = { addEventListener: vi.fn() };
  private onLoad: () => void = () => undefined;
  addEventListener(type: string, listener: () => void) {
    if (type === "load") this.onLoad = listener;
  }
  open = vi.fn();
  setRequestHeader = vi.fn();
  getResponseHeader(name: string) {
    return name === "x-request-id" ? RefusingXhr.requestId : null;
  }
  send() {
    this.onLoad();
  }
}

const quietErrors = () =>
  vi.spyOn(console, "error").mockImplementation(() => undefined);

describe("the upload page", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    RefusingXhr.requestId = "req-503";
    vi.stubGlobal("XMLHttpRequest", RefusingXhr);
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => false });
    vi.mocked(apiClient.getToken).mockResolvedValue("token-123");
    vi.mocked(apiClient.getUploadUrl).mockResolvedValue({
      data: {
        upload_url: "https://store.example/audio/first.webm?sig=one",
        user_upload_s3_file_key: "uploads/first.webm",
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("goes back to the Decisions page when closed", async () => {
    render(<UploadPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(push).toHaveBeenCalledExactlyOnceWith(DECISIONS_HREF);
  });

  it("does not redirect with redesign_add_recording on: Add a recording does not exist yet", async () => {
    render(<UploadPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Upload file" })).toBeTruthy();
  });

  it("shows no error and no report before anything fails", async () => {
    render(<UploadPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Error report")).toBeNull();
  });

  it("after a failed upload shows the error with its request ID, and a report of the upload", async () => {
    quietErrors();
    render(<UploadPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByRole("alert").textContent).toBe(
      "Upload failed with status 503: Service Unavailable (req req-503)"
    );
    expect(screen.getByText("Status: idle")).toBeTruthy();
    expect(setIsProcessingTranscription).toHaveBeenCalledWith(false);
    expect(
      JSON.parse(document.querySelector("pre")?.textContent ?? "null")
    ).toMatchObject({
      title: "Audio upload/transcription failure",
      backend: { request_id: "req-503", status_code: 503 },
      recording: {
        mode: "upload",
        file_size_bytes: 2048,
        duration_seconds: null,
      },
      error_message: "Upload failed with status 503: Service Unavailable",
      extra: { user_upload_key: "uploads/first.webm", backup_id: "backup-7" },
    });
  });

  it("shows the error alone when the service named no request", async () => {
    quietErrors();
    RefusingXhr.requestId = null;
    render(<UploadPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByRole("alert").textContent?.trim()).toBe(
      "Upload failed with status 503: Service Unavailable"
    );
  });
});

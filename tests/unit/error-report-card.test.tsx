import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorReportCard from "@/components/ui/error-report-card";
import { track } from "@/lib/analytics";

vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

const reportShown = () =>
  JSON.parse(document.querySelector("pre")?.textContent ?? "null");

const UPLOAD_FAILURE = {
  title: "Audio upload/transcription failure",
  userEmail: "judge@example.test",
  requestId: "req-42",
  statusCode: 503,
  recordingMode: "upload" as const,
  fileSizeBytes: 2048,
  durationSeconds: 61,
  errorMessage: "Upload failed with status 503: Service Unavailable",
  extra: { backup_id: "backup-1" },
};

describe("ErrorReportCard", () => {
  let writeText: ReturnType<typeof vi.fn>;
  let clicked: HTMLAnchorElement[];

  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    clicked = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked.push(this);
    });
  });

  afterEach(() => {
    vi.mocked(HTMLAnchorElement.prototype.click).mockRestore();
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("shows the failure's details in a report support can read", () => {
    render(<ErrorReportCard data={UPLOAD_FAILURE} />);

    const report = reportShown();
    expect(report).toEqual({
      title: "Audio upload/transcription failure",
      timestamp: expect.any(String),
      location: window.location.href,
      environment: "test",
      apiBaseUrl: "http://localhost:8000",
      user: { email: "judge@example.test" },
      backend: { request_id: "req-42", status_code: 503 },
      recording: {
        mode: "upload",
        file_size_bytes: 2048,
        duration_seconds: 61,
      },
      client: {
        user_agent: navigator.userAgent,
        platform: navigator.platform,
        language: navigator.language,
        online: navigator.onLine,
      },
      error_message: "Upload failed with status 503: Service Unavailable",
      extra: { backup_id: "backup-1" },
    });
    expect(Number.isNaN(Date.parse(report.timestamp))).toBe(false);
  });

  it("fills what it was not told with a default title and nulls", () => {
    render(<ErrorReportCard data={{}} />);

    expect(reportShown()).toMatchObject({
      title: "BenchNotes Error Report",
      user: { email: null },
      backend: { request_id: null, status_code: null },
      recording: { mode: null, file_size_bytes: null, duration_seconds: null },
      error_message: null,
      extra: {},
    });
  });

  it("keeps a status, size and duration of 0, which are values, but not an empty request ID", () => {
    render(
      <ErrorReportCard
        data={{
          requestId: "",
          statusCode: 0,
          fileSizeBytes: 0,
          durationSeconds: 0,
        }}
      />
    );

    expect(reportShown()).toMatchObject({
      backend: { request_id: null, status_code: 0 },
      recording: { file_size_bytes: 0, duration_seconds: 0 },
    });
  });

  it("copies the report to the clipboard and records that it was copied", async () => {
    render(<ErrorReportCard data={UPLOAD_FAILURE} />);
    const shown = document.querySelector("pre")?.textContent;

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });

    expect(writeText).toHaveBeenCalledExactlyOnceWith(shown);
    expect(track).toHaveBeenCalledExactlyOnceWith("error_report_copied", {
      request_id: "req-42",
    });
  });

  it("records nothing when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("Not allowed"));
    render(<ErrorReportCard data={UPLOAD_FAILURE} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(track).not.toHaveBeenCalled();
  });

  it("downloads the report as a JSON file named by its request ID", async () => {
    render(<ErrorReportCard data={UPLOAD_FAILURE} />);
    const shown = document.querySelector("pre")?.textContent;

    fireEvent.click(screen.getByRole("button", { name: "Download JSON" }));

    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe("error-report-req-42.json");
    expect(clicked[0].getAttribute("href")).toBe("blob:mock-url");
    const [blob] = vi.mocked(URL.createObjectURL).mock.calls[0] as [Blob];
    expect(blob.type).toBe("application/json");
    expect(await blob.text()).toBe(shown);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
    expect(track).toHaveBeenCalledExactlyOnceWith("error_report_downloaded", {
      request_id: "req-42",
    });
  });

  it("names the download 'unknown' when there is no request ID", () => {
    render(
      <ErrorReportCard data={{ errorMessage: "Network error during upload" }} />
    );

    fireEvent.click(screen.getByRole("button", { name: "Download JSON" }));

    expect(clicked[0].download).toBe("error-report-unknown.json");
    expect(track).toHaveBeenCalledExactlyOnceWith("error_report_downloaded", {
      request_id: null,
    });
  });
});

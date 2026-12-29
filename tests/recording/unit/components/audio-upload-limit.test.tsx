import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";
import { type ApiResponse, apiClient } from "@/lib/api-client";
import {
  DEFAULT_MAX_RECORDING_SECONDS,
  describeRecordingLimit,
  parseRuntimeFlags,
  resolveMaxRecordingSeconds,
} from "@/lib/flags/runtime-flags";
import { RuntimeFlagsProvider } from "@/providers/runtime-flags";
import { ME } from "../../../access-helpers";

// DIAAT-408: the dropzone's "Recordings up to ..." is the longest recording the
// API accepts now (GET /api/flags, max_recording_seconds), not a fixed string.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
const { readAudioDurationSeconds, uploadRecording } = vi.hoisted(() => ({
  readAudioDurationSeconds: vi.fn(),
  uploadRecording: vi.fn(),
}));
vi.mock("@/lib/recording/audio-duration", () => ({ readAudioDurationSeconds }));
vi.mock("@/lib/recording/upload-recording", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/recording/upload-recording")
  >()),
  uploadRecording,
}));
vi.mock("@/providers/access", () => ({ useAccess: () => ({ me: ME.judge }) }));

const request = vi.mocked(apiClient.request);

const mount = () =>
  render(
    <RuntimeFlagsProvider>
      <AudioUpload onUploaded={vi.fn()} />
    </RuntimeFlagsProvider>
  );

beforeEach(() => {
  request.mockReset();
});

describe("the dropzone's length hint", () => {
  it("says 4 hours until the API has answered", () => {
    request.mockReturnValue(new Promise(() => undefined));
    mount();
    expect(screen.getByText(/up to 4 hours\./i)).toBeTruthy();
  });

  it("says 8 hours when the API says the limit is 28800 seconds", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, max_recording_seconds: 28_800 },
    });
    mount();
    expect(await screen.findByText(/up to 8 hours\./i)).toBeTruthy();
    expect(screen.queryByText(/up to 4 hours/i)).toBeNull();
  });

  it("says 4 hours for an API that does not send the limit (before DIAAT-408)", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mount();
    expect(await screen.findByText(/up to 4 hours\./i)).toBeTruthy();
  });
});

// DIAAT-460: the length is checked against the API's limit before sending,
// also when the limit arrives after the file was chosen.
describe("the length check", () => {
  it("refuses at submit a recording chosen before a lower limit was known", async () => {
    let flags: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockReturnValue(
      new Promise<ApiResponse<unknown>>((resolve) => {
        flags = resolve;
      })
    );
    readAudioDurationSeconds.mockResolvedValue(2 * 60 * 60);
    mount();

    fireEvent.change(screen.getByLabelText("Audio file input"), {
      target: {
        files: [new File(["x"], "hearing.wav", { type: "audio/wav" })],
      },
    });
    expect(await screen.findByText("Selected: hearing.wav")).toBeTruthy();
    await waitFor(() => expect(readAudioDurationSeconds).toHaveBeenCalled());
    flags({
      data: { dictation_enabled: true, max_recording_seconds: 3_600 },
    });
    expect(await screen.findByText(/up to 1 hour\./i)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Transcribe a recording" })
    );

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading").textContent).toBe(
      "This file can't be uploaded"
    );
    expect(alert.textContent).toContain(
      "The recording is 2 hours long. Recordings can be at most 1 hour."
    );
    expect(uploadRecording).not.toHaveBeenCalled();
  });
});

describe("the length check before the limit is known", () => {
  it("does not refuse by 4 hours a recording the API's own limit takes", async () => {
    let flags: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockReturnValue(
      new Promise<ApiResponse<unknown>>((resolve) => {
        flags = resolve;
      })
    );
    readAudioDurationSeconds.mockResolvedValue(5 * 60 * 60);
    uploadRecording.mockResolvedValue({ id: "job-1" });
    mount();

    fireEvent.change(screen.getByLabelText("Audio file input"), {
      target: {
        files: [new File(["x"], "hearing.wav", { type: "audio/wav" })],
      },
    });
    expect(await screen.findByText("Selected: hearing.wav")).toBeTruthy();
    await waitFor(() => expect(readAudioDurationSeconds).toHaveBeenCalled());
    flags({
      data: { dictation_enabled: true, max_recording_seconds: 8 * 60 * 60 },
    });
    expect(await screen.findByText(/up to 8 hours\./i)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Transcribe a recording" })
    );

    await waitFor(() => expect(uploadRecording).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("max_recording_seconds in the flags", () => {
  it("is read when it is a positive number, and left out otherwise", () => {
    expect(
      parseRuntimeFlags({
        dictation_enabled: true,
        max_recording_seconds: 14_400,
      })
    ).toMatchObject({ dictation_enabled: true, max_recording_seconds: 14_400 });
    for (const bad of ["x", 0, -5, null, Number.NaN]) {
      expect(
        parseRuntimeFlags({
          dictation_enabled: true,
          max_recording_seconds: bad,
        })?.max_recording_seconds
      ).toBeUndefined();
    }
  });

  it("resolves to the API's value, else 4 hours", () => {
    expect(
      resolveMaxRecordingSeconds({
        dictation_enabled: true,
        max_recording_seconds: 28_800,
      })
    ).toBe(28_800);
    expect(resolveMaxRecordingSeconds({ dictation_enabled: true })).toBe(
      DEFAULT_MAX_RECORDING_SECONDS
    );
    expect(resolveMaxRecordingSeconds(null)).toBe(14_400);
  });

  it.each([
    [14_400, "4 hours"],
    [28_800, "8 hours"],
    [12_600, "3 hours 30 minutes"],
    [3_600, "1 hour"],
    [60, "1 minute"],
    [5_400, "1 hour 30 minutes"],
  ])("%d seconds is described as %s", (seconds, text) => {
    expect(describeRecordingLimit(seconds)).toBe(text);
  });
});

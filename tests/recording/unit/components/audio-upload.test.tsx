import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";
import { jobPath } from "@/lib/recording/routes";
import type { TranscriptionJob } from "@/lib/recording/types";
import {
  EMPTY,
  failureFromResponse,
  NO_ANSWER,
  NOT_AUDIO,
  shortReference,
  UNAVAILABLE,
  UNREADABLE,
  UNREADABLE_AFTER_NO_ANSWER,
  UNUSABLE_NAME,
} from "@/lib/recording/upload-failure";
import {
  RecordingUploadError,
  type UploadHearing,
} from "@/lib/recording/upload-recording";
import { DEFAULT_SUPPORT_EMAIL as SUPPORT_EMAIL } from "@/lib/support-contact";

const mocks = vi.hoisted(() => ({
  uploadRecording: vi.fn(),
  findUploadedJob: vi.fn(),
  readAudioDurationSeconds: vi.fn(),
  track: vi.fn(),
  transferFailed: vi.fn(),
}));

vi.mock("@/lib/recording/upload-recording", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/recording/upload-recording")
  >()),
  uploadRecording: mocks.uploadRecording,
  findUploadedJob: mocks.findUploadedJob,
}));

vi.mock("@/lib/recording/audio-duration", () => ({
  readAudioDurationSeconds: mocks.readAudioDurationSeconds,
}));

vi.mock("@/lib/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics")>()),
  track: mocks.track,
}));

vi.mock("@/lib/browser-failures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/browser-failures")>()),
  browserFailures: { transferFailed: mocks.transferFailed },
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

const JOB = { id: "job-1", audioFileName: "day2.mp3" } as TranscriptionJob;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const audio = (name = "day2.mp3") =>
  new File(["bytes"], name, { type: "audio/mpeg" });
// A name that gives the case reference 1234567/2024 and the date 2026-12-01.
const recorded = () =>
  new File(
    ["bytes"],
    "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
    { type: "video/mp4" }
  );
const input = () => screen.getByLabelText("Audio file input");
const button = (name = "Transcribe a recording") =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
// What the last (or the given) upload was sent with.
const sent = (call = -1): UploadHearing =>
  mocks.uploadRecording.mock.calls.at(call)?.[1];
// Chooses files as a drop would, whatever their type: user.upload leaves out
// those the input's accept attribute does not list.
const drop = (...files: File[]) =>
  fireEvent.change(input(), { target: { files } });
// The file chooser: the drop zone, a button named by what it says.
const chooser = () =>
  screen.getByRole("button", {
    name: /drag and drop an audio file|drop the audio file/i,
  });
// The file, which the browser can no longer read from its `from`-th read on,
// as one moved or changed since it was chosen.
function unreadable(file: File, from = 1): File {
  const slice = file.slice.bind(file);
  let reads = 0;
  Object.defineProperty(file, "slice", {
    value: (...args: Parameters<File["slice"]>) => {
      reads += 1;
      return reads >= from
        ? {
            arrayBuffer: () =>
              Promise.reject(new DOMException("", "NotReadableError")),
          }
        : slice(...args);
    },
  });
  return file;
}

beforeEach(() => {
  mocks.uploadRecording.mockReset().mockResolvedValue(JOB);
  // As fetch does, a lookup whose signal is already aborted fails.
  mocks.findUploadedJob
    .mockReset()
    .mockImplementation(async (_reference: string, signal?: AbortSignal) => {
      if (signal?.aborted) throw signal.reason;
      return null;
    });
  mocks.readAudioDurationSeconds.mockReset().mockResolvedValue(undefined);
  // The size limit is unknown, as when GET /api/upload cannot be read.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false, json: async () => ({}) }))
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("AudioUpload dropzone", () => {
  it("tells the user the longest recording and which formats suit long ones", () => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    expect(screen.getByText(/up to 4 hours/i)).toBeDefined();
    expect(
      screen.getByText(/MP3 or M4A files are much smaller than WAV/i)
    ).toBeDefined();
  });

  it("is one named button, reached by Tab, that opens the chooser from the keyboard (4.1.2, 2.4.6)", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(HTMLInputElement.prototype, "click");
    render(<AudioUpload onUploaded={vi.fn()} />);

    const zone = screen.getByRole("button", {
      name: "Drag and drop an audio file, or click to browse",
    });
    expect(zone).toBe(chooser());
    expect(zone.getAttribute("role")).toBe("button");
    expect(zone.getAttribute("aria-describedby")).not.toBeNull();
    expect(
      document.getElementById(zone.getAttribute("aria-describedby") as string)
        ?.textContent
    ).toMatch(/MP3, WAV, MP4, M4A, OGG, FLAC supported/);
    await user.tab();
    expect(document.activeElement).toBe(zone);
    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalled();
    open.mockRestore();
  });

  it("still lists the supported formats", () => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    expect(
      screen.getByText(/MP3, WAV, MP4, M4A, OGG, FLAC supported/)
    ).toBeDefined();
  });
});

// DIAAT-428: the date of the hearing day the recording is of.
describe("AudioUpload hearing date", () => {
  const file = () => new File(["bytes"], "day2.mp3", { type: "audio/mpeg" });

  it("does not ask for a date unless told to, and sends none", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);

    expect(screen.queryByLabelText("Date of the hearing")).toBeNull();
    await user.upload(input(), file());
    await user.click(button());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(mocks.uploadRecording.mock.calls[0][0]).toBeInstanceOf(File);
    expect(sent().hearingDate).toBeUndefined();
  });

  it("asks for the date, today in London unless changed, and sends it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-01T23:30:00Z"));
    const user = userEvent.setup();
    render(
      <AudioUpload
        onUploaded={vi.fn()}
        askHearingDate
        submitLabel="Add to this hearing"
      />
    );

    const date = screen.getByLabelText(
      "Date of the hearing"
    ) as HTMLInputElement;
    expect(date.value).toBe("2026-07-02");
    await user.upload(input(), file());
    await user.click(button("Add to this hearing"));
    await waitFor(() => expect(sent()?.hearingDate).toBe("2026-07-02"));

    fireEvent.change(date, { target: { value: "2026-06-30" } });
    await user.upload(input(), file());
    await user.click(button("Add to this hearing"));
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent().hearingDate).toBe("2026-06-30");
  });

  it("does not send without a date", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askHearingDate />);

    fireEvent.change(screen.getByLabelText("Date of the hearing"), {
      target: { value: "" },
    });
    await user.upload(input(), file());
    await user.click(button());

    expect(mocks.uploadRecording).not.toHaveBeenCalled();
  });
});

// DIAAT-459: the date a recorder's file name gives, until the user sets one.
describe("AudioUpload date from the file name", () => {
  const named = (started: string) =>
    new File(["bytes"], `ABC1-000-1234567-2024_${started}-UTC_0.mp4`, {
      type: "video/mp4",
    });
  const dateField = () =>
    screen.getByLabelText("Date of the hearing") as HTMLInputElement;

  it("takes the date the name gives, says so, and sends it", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askHearingDate />);

    await user.upload(input(), named("2026-07-01-23.30.00.000"));

    expect(dateField().value).toBe("2026-07-02");
    const note = screen.getByRole("status");
    expect(note.textContent).toBe("Taken from the file’s name: 2 July 2026.");
    expect(dateField().getAttribute("aria-describedby")).toBe(note.id);
    await user.click(button());
    await waitFor(() => expect(sent()?.hearingDate).toBe("2026-07-02"));
  });

  it("goes back to today for a file whose name gives no date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T10:00:00Z"));
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askHearingDate />);

    await user.upload(input(), named("2026-12-01-14.05.30.000"));
    expect(dateField().value).toBe("2026-12-01");
    await user.upload(input(), audio());

    expect(dateField().value).toBe("2026-12-07");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("keeps a date the user typed, and a name with no date leaves it", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askHearingDate />);

    await user.upload(input(), named("2026-12-01-14.05.30.000"));
    fireEvent.change(dateField(), { target: { value: "2026-11-30" } });
    expect(screen.getByRole("status").textContent).toBe("");

    await user.upload(input(), audio());
    expect(dateField().value).toBe("2026-11-30");
  });

  it("goes back to the date typed once a chosen name stops giving one", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askHearingDate />);

    fireEvent.change(dateField(), { target: { value: "2026-11-30" } });
    await user.upload(input(), named("2026-12-01-14.05.30.000"));
    expect(dateField().value).toBe("2026-12-01");
    await user.upload(input(), audio());

    expect(dateField().value).toBe("2026-11-30");
  });

  it("takes the date of another file whose name gives one, over a date typed", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askHearingDate />);

    fireEvent.change(dateField(), { target: { value: "2026-11-30" } });
    await user.upload(input(), named("2026-12-01-14.05.30.000"));

    expect(dateField().value).toBe("2026-12-01");
    expect(screen.getByRole("status").textContent).toBe(
      "Taken from the file’s name: 1 December 2026."
    );
  });
});

// DIAAT-459: the hearing's case reference, filled in from the file's name.
describe("AudioUpload case reference", () => {
  const field = () =>
    screen.getByLabelText("Case reference") as HTMLInputElement;

  it("is asked for once a file is chosen, filled in from its name, and sent", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askCaseReference />);

    expect(screen.queryByLabelText("Case reference")).toBeNull();
    await user.upload(input(), recorded());

    expect(field().value).toBe("1234567/2024");
    expect(field().getAttribute("aria-describedby")).toBe(
      screen.getByText("Filled in from the file name. You can change it.").id
    );
    await user.click(button());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      hearingDate: undefined,
      caseReference: "1234567/2024",
    });
  });

  it("sends what is typed, less the spaces at its ends, with the date", async () => {
    const user = userEvent.setup();
    render(
      <AudioUpload onUploaded={vi.fn()} askCaseReference askHearingDate />
    );

    await user.upload(input(), recorded());
    await user.clear(field());
    await user.type(field(), "  PA/12345/2026 ");
    await user.click(button());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(sent()).toMatchObject({
      hearingDate: "2026-12-01",
      caseReference: "PA/12345/2026",
    });
  });

  it("is filled in again from the next file chosen", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askCaseReference />);

    await user.upload(input(), recorded());
    await user.type(field(), " typed");
    await user.upload(
      input(),
      new File(["bytes"], "PA_50123_2024_hearing.mp3", { type: "audio/mpeg" })
    );

    expect(field().value).toBe("PA/50123/2024/hearing");
  });

  it.each([
    ["", "Enter a case reference"],
    ["x".repeat(201), "Case reference must be 200 characters or fewer"],
  ])("does not send %j, says why and puts the cursor in the field", async (typed, error) => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askCaseReference />);

    await user.upload(input(), recorded());
    fireEvent.change(field(), { target: { value: typed } });
    await user.click(button());

    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")?.split(" ")).toContain(
      screen.getByText(error).id
    );
    expect(document.activeElement).toBe(field());
  });

  it("forgets the error once another file is chosen", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askCaseReference />);

    await user.upload(input(), recorded());
    await user.clear(field());
    await user.click(button());
    await user.upload(input(), recorded());

    expect(screen.queryByText("Enter a case reference")).toBeNull();
    expect(field().getAttribute("aria-invalid")).toBe("false");
  });

  it("puts the error up as an alert, and again as a new one, so that it is read out each time", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} askCaseReference />);

    await user.upload(input(), recorded());
    await user.clear(field());
    await user.click(button());
    const first = screen.getByRole("alert");
    expect(first.textContent).toBe("Error: Enter a case reference");
    await user.click(button());

    const again = screen.getByRole("alert");
    expect(again.textContent).toBe("Error: Enter a case reference");
    expect(again).not.toBe(first);
  });
});

// DIAAT-460: a file the page refuses before sending any of it, with words
// that say what to do instead, kept in the form until another is chosen.
describe("AudioUpload refuses before sending", () => {
  const heading = (alert: HTMLElement) =>
    within(alert).getByRole("heading").textContent;

  it("refuses a file that is not audio, saying which formats to use", async () => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    drop(new File(["%PDF"], "notes.pdf", { type: "application/pdf" }));

    const alert = await screen.findByRole("alert");
    expect(heading(alert)).toBe("This file can't be uploaded");
    expect(alert.textContent).toContain(
      "Upload the recording as an MP3, M4A, WAV, MP4, OGG or FLAC file."
    );
    expect(
      within(alert).queryByRole("button", { name: "Try again" })
    ).toBeNull();
    expect(mocks.track).toHaveBeenCalledWith("file_upload_validation_failed", {
      reason: "unsupported_mime_type",
      file_type: "application/pdf",
      file_size_bytes: 4,
    });
  });

  it("says to open a ZIP and upload the recording inside it", async () => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    drop(new File(["PK"], "hearing.zip", { type: "application/zip" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Open it on your computer and upload the recording inside it."
    );
    expect(mocks.track).toHaveBeenCalledWith(
      "file_upload_validation_failed",
      expect.objectContaining({ reason: "archive" })
    );
  });

  it("knows an archive renamed as audio by its first bytes, and never sends it", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);

    await user.upload(
      input(),
      new File(
        [new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14])],
        "hearing.mp3",
        {
          type: "audio/mpeg",
        }
      )
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "This is a ZIP or other compressed file."
    );
    expect(screen.queryByText(/Selected:/)).toBeNull();
    expect(button().disabled).toBe(true);
    expect(mocks.readAudioDurationSeconds).not.toHaveBeenCalled();
  });

  it("asks for one recording at a time when several are chosen", async () => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    drop(audio("day1.mp3"), audio("day2.mp3"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Upload one recording at a time.");
    expect(mocks.track).toHaveBeenCalledWith(
      "file_upload_validation_failed",
      expect.objectContaining({ reason: "several_files" })
    );
  });

  it("asks for one recording at a time when a recording and another file are dropped together", async () => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    drop(audio(), new File(["%PDF"], "notes.pdf", { type: "application/pdf" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Upload one recording at a time.");
    expect(screen.queryByText(/Selected:/)).toBeNull();
  });

  it.each([
    [
      "a file /api/upload would refuse by its name",
      () => new File(["bytes"], "hearing.opus", { type: "audio/ogg" }),
      NOT_AUDIO.message,
      "unsupported_mime_type",
    ],
    [
      "an empty file",
      () => new File([], "hearing.mp3", { type: "audio/mpeg" }),
      EMPTY.message,
      "empty",
    ],
    [
      "a file whose name the route cannot take",
      () => new File(["bytes"], "day\\2.mp3", { type: "audio/mpeg" }),
      UNUSABLE_NAME.message,
      "unusable_name",
    ],
    [
      "a file the browser can no longer read",
      () => unreadable(audio()),
      UNREADABLE.message,
      "unreadable",
    ],
  ])("refuses %s without sending it", async (_label, file, message, reason) => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    drop(file());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(message);
    expect(mocks.track).toHaveBeenCalledWith(
      "file_upload_validation_failed",
      expect.objectContaining({ reason })
    );
    expect(button().disabled).toBe(true);
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
  });

  it("refuses a recording longer than the limit, and says to split it", async () => {
    mocks.readAudioDurationSeconds.mockResolvedValue(5 * 60 * 60);
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);

    await user.upload(
      input(),
      new File(["bytes"], "hearing.wav", { type: "audio/wav" })
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "The recording is 5 hours long. Recordings can be at most 4 hours. Split it into parts shorter than 4 hours and upload each part."
    );
    expect(screen.queryByText(/Selected:/)).toBeNull();
    expect(mocks.track).toHaveBeenCalledWith(
      "file_upload_validation_failed",
      expect.objectContaining({ reason: "too_long" })
    );
  });

  it("sends the length it read, so that it is not read again", async () => {
    mocks.readAudioDurationSeconds.mockResolvedValue(3600.5);
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);

    await user.upload(input(), audio());
    await user.click(button());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(sent().durationSeconds).toBe(3600.5);
    expect(mocks.readAudioDurationSeconds).toHaveBeenCalledTimes(1);
  });

  it("takes the message down once a good file is chosen", async () => {
    render(<AudioUpload onUploaded={vi.fn()} />);
    drop(new File(["%PDF"], "notes.pdf", { type: "application/pdf" }));
    await screen.findByRole("alert");

    drop(audio());

    expect(await screen.findByText("Selected: day2.mp3")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("moves the focus to the message, so that it is read out", async () => {
    render(<AudioUpload onUploaded={vi.fn()} />);

    drop(new File(["%PDF"], "notes.pdf", { type: "application/pdf" }));

    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(document.activeElement).toBe(within(alert).getByRole("heading"))
    );
  });

  it("puts the focus on the file chooser once the refusal is dismissed", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);
    drop(new File(["%PDF"], "notes.pdf", { type: "application/pdf" }));
    const alert = await screen.findByRole("alert");

    await user.click(within(alert).getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(chooser());
  });
});

// DIAAT-460: a recording that was sent but not added, said in the form, with
// a reference support can find the attempt by; a retry of the same choice
// carries the same reference, so it can never make a second job.
describe("AudioUpload when the recording is not added", () => {
  async function failOnce(
    err: unknown,
    props: Partial<React.ComponentProps<typeof AudioUpload>> = {},
    file = audio()
  ) {
    mocks.uploadRecording.mockRejectedValueOnce(err);
    const user = userEvent.setup();
    const onUploaded = vi.fn();
    const view = render(<AudioUpload onUploaded={onUploaded} {...props} />);
    await user.upload(input(), file);
    await user.click(button());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    return { user, onUploaded, file, view };
  }

  it("says so, with what to do and a reference to quote, and tries again with the same reference", async () => {
    const { user, onUploaded, file } = await failOnce(
      new RecordingUploadError(UNAVAILABLE, 502)
    );

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading").textContent).toBe(
      "The recording has not been added"
    );
    expect(alert.textContent).toContain(UNAVAILABLE.message);
    const reference = sent().reference as string;
    expect(reference).toMatch(UUID);
    expect(within(alert).getByText(shortReference(reference))).toBeDefined();
    expect(
      within(alert)
        .getByRole("link", { name: SUPPORT_EMAIL })
        .getAttribute("href")
    ).toBe(`mailto:${SUPPORT_EMAIL}`);
    expect(mocks.transferFailed).toHaveBeenCalledWith({
      code: "http.502",
      status: 502,
      file,
      attempt: 1,
    });

    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(JOB, file));
    expect(mocks.uploadRecording).toHaveBeenCalledTimes(2);
    expect(sent().reference).toBe(reference);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Selected:/)).toBeNull();
  });

  it("puts the focus on the button once the message is dismissed, ready to try again", async () => {
    const { user } = await failOnce(new RecordingUploadError(UNAVAILABLE, 502));
    const alert = await screen.findByRole("alert");

    await user.click(within(alert).getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("refuses a file the browser can no longer read once Upload is pressed, without sending it", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);
    await user.upload(input(), unreadable(audio(), 2));
    await screen.findByText("Selected: day2.mp3");

    await user.click(button());

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(UNREADABLE.message);
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith(
      "file_upload_validation_failed",
      expect.objectContaining({ reason: "unreadable" })
    );
    expect(screen.queryByText(/Selected:/)).toBeNull();
  });

  it("makes a new reference once the date of the hearing changes", async () => {
    const { user } = await failOnce(
      new RecordingUploadError(UNAVAILABLE, 502),
      {
        askHearingDate: true,
      }
    );
    const first = sent().reference;
    await screen.findByRole("alert");

    fireEvent.change(screen.getByLabelText("Date of the hearing"), {
      target: { value: "2026-11-30" },
    });
    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent().reference).toMatch(UUID);
    expect(sent().reference).not.toBe(first);
  });

  it("makes a new reference once the case reference changes", async () => {
    const { user } = await failOnce(
      new RecordingUploadError(UNAVAILABLE, 502),
      { askCaseReference: true },
      recorded()
    );
    const first = sent().reference;
    await screen.findByRole("alert");

    await user.type(screen.getByLabelText("Case reference"), "A");
    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent().caseReference).toBe("1234567/2024A");
    expect(sent().reference).toMatch(UUID);
    expect(sent().reference).not.toBe(first);
  });

  it("makes a new reference for another file", async () => {
    const { user } = await failOnce(new RecordingUploadError(UNAVAILABLE, 502));
    const first = sent().reference;

    await user.upload(input(), audio("day3.mp3"));
    await user.click(button());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent().reference).not.toBe(first);
  });

  it("makes a new reference after the API said the old one was used elsewhere (409)", async () => {
    const { user } = await failOnce(new RecordingUploadError(UNAVAILABLE, 409));
    const first = sent().reference;

    await user.click(await screen.findByRole("button", { name: "Try again" }));

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent().reference).not.toBe(first);
  });

  it("keeps the reference of other details after the API said one was used elsewhere (409)", async () => {
    const { user } = await failOnce(
      new RecordingUploadError(UNAVAILABLE, 502),
      { askCaseReference: true },
      recorded()
    );
    const first = sent().reference;
    mocks.uploadRecording.mockRejectedValueOnce(
      new RecordingUploadError(UNAVAILABLE, 409)
    );

    await user.type(screen.getByLabelText("Case reference"), "A");
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    const again = await screen.findByRole("button", { name: "Try again" });
    await user.type(screen.getByLabelText("Case reference"), "{Backspace}");
    await user.click(again);

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(3));
    expect(sent(-2).reference).not.toBe(first);
    expect(sent()).toMatchObject({
      caseReference: "1234567/2024",
      reference: first,
    });
  });

  it("shows the API's refusal of the file without a reference or Try again", async () => {
    const refused = failureFromResponse(422, {
      error:
        "The recording is 5 hours long. Recordings can be at most 4 hours.",
    });
    const { user } = await failOnce(new RecordingUploadError(refused, 422));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "The recording is 5 hours long. Recordings can be at most 4 hours."
    );
    expect(alert.textContent).not.toContain("quote reference");
    expect(
      within(alert).queryByRole("button", { name: "Try again" })
    ).toBeNull();

    await user.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves a refusal about who the user is to the access notice", async () => {
    await failOnce(new RecordingUploadError(null, 409));

    await waitFor(() => expect(button().disabled).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.transferFailed).not.toHaveBeenCalled();
  });

  it("takes an unexpected error for a failure to add", async () => {
    const { file } = await failOnce(new Error("boom"));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(UNAVAILABLE.message);
    expect(mocks.transferFailed).toHaveBeenCalledWith({
      code: "upload.failed",
      status: undefined,
      file,
      attempt: 1,
    });
  });

  it("puts up a new message for each failure, so that each is read out", async () => {
    mocks.uploadRecording.mockRejectedValueOnce(
      new RecordingUploadError(UNAVAILABLE, 502)
    );
    const { user } = await failOnce(new RecordingUploadError(UNAVAILABLE, 502));
    const first = await screen.findByRole("alert");

    await user.click(within(first).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    const again = await screen.findByRole("alert");
    expect(again).not.toBe(first);
    expect(mocks.transferFailed).toHaveBeenLastCalledWith(
      expect.objectContaining({ attempt: 2 })
    );
  });
});

// DIAAT-460: an upload whose answer never came (the connection dropped, or
// an error page from the edge) may have made a job all the same: the page
// asks, by its reference, for up to 3 minutes before saying it did not.
describe("AudioUpload after no answer", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      toFake: ["setTimeout", "clearTimeout", "Date"],
    });
  });

  async function noAnswer(
    props: Partial<React.ComponentProps<typeof AudioUpload>> = {},
    file = audio()
  ) {
    mocks.uploadRecording.mockRejectedValueOnce(
      new RecordingUploadError(NO_ANSWER, 504)
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onUploaded = vi.fn();
    const view = render(<AudioUpload onUploaded={onUploaded} {...props} />);
    await user.upload(input(), file);
    await user.click(button());
    await screen.findByText(/Checking whether your recording arrived/);
    return { user, onUploaded, file, view, reference: sent().reference };
  }

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("says it is checking, and holds the button meanwhile", async () => {
    const { file } = await noAnswer();

    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("heading").textContent).toBe(
      "We couldn't finish uploading this recording"
    );
    expect(within(alert).queryByRole("button")).toBeNull();
    expect(button().disabled).toBe(true);
    expect(mocks.transferFailed).toHaveBeenCalledWith({
      code: "upload.no_answer",
      status: 504,
      file,
      attempt: 1,
    });
  });

  it("links to the recording when it arrived after all", async () => {
    mocks.findUploadedJob
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(JOB);
    const { onUploaded, file, reference } = await noAnswer();

    await wait(5_000);
    expect(mocks.findUploadedJob).toHaveBeenCalledWith(
      reference,
      expect.any(AbortSignal)
    );
    await wait(5_000);

    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Your recording was added after all");
    expect(status.textContent).toContain("You don’t need to upload it again.");
    expect(
      within(status)
        .getByRole("link", { name: "Open the recording" })
        .getAttribute("href")
    ).toBe(jobPath("job-1"));
    expect(onUploaded).toHaveBeenCalledWith(JOB, file);
    expect(screen.queryByText(/Selected:/)).toBeNull();
    await wait(30_000);
    expect(mocks.findUploadedJob).toHaveBeenCalledTimes(2);
  });

  it("never takes another recording's job for this one", async () => {
    mocks.findUploadedJob.mockResolvedValue({
      ...JOB,
      audioFileName: "another.mp3",
    });
    await noAnswer();

    await wait(180_000);

    expect(screen.queryByText(/added after all/)).toBeNull();
    expect(
      within(screen.getByRole("alert")).getByRole("heading").textContent
    ).toBe("The recording has not been added");
  });

  it("says it has not been added once 3 minutes of checks found nothing, and tries again with the same reference", async () => {
    const { user, reference } = await noAnswer();

    await wait(165_000);
    expect(screen.queryByText(/has not been added/)).toBeNull();
    await wait(15_000);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("heading").textContent).toBe(
      "The recording has not been added"
    );
    expect(
      within(alert).getByText(shortReference(reference as string))
    ).toBeDefined();
    const checks = mocks.findUploadedJob.mock.calls.length;
    expect(checks).toBeGreaterThanOrEqual(34);
    expect(checks).toBeLessThanOrEqual(35);
    await wait(30_000);
    expect(mocks.findUploadedJob).toHaveBeenCalledTimes(checks);

    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent().reference).toBe(reference);
  });

  // A check that gets no answer until it is stopped, as a fetch does.
  const answersOnlyWhenStopped = (_reference: string, signal: AbortSignal) =>
    new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });

  it("stops a check still waiting at 3 minutes, and says it could not check", async () => {
    mocks.findUploadedJob.mockImplementation(answersOnlyWhenStopped);
    await noAnswer();

    await wait(170_000);
    expect(screen.queryByText(/couldn't check/)).toBeNull();
    await wait(15_000);

    expect(
      within(screen.getByRole("alert")).getByRole("heading").textContent
    ).toBe("We couldn't check whether your recording arrived");
    expect(mocks.findUploadedJob).toHaveBeenCalledTimes(1);
  });

  it("gives its last check time to answer before the 3 minutes are up", async () => {
    mocks.findUploadedJob.mockImplementation(
      (_reference: string, signal: AbortSignal) =>
        new Promise<null>((resolve, reject) => {
          const answer = setTimeout(() => resolve(null), 1_000);
          signal.addEventListener("abort", () => {
            clearTimeout(answer);
            reject(signal.reason);
          });
        })
    );
    await noAnswer();

    await wait(180_000);

    expect(
      within(screen.getByRole("alert")).getByRole("heading").textContent
    ).toBe("The recording has not been added");
  });

  it("stops checking by 3 minutes even if the computer's clock is put back", async () => {
    await noAnswer();
    await wait(100_000);
    vi.setSystemTime(Date.now() - 60_000);

    await wait(85_000);

    expect(
      screen.queryByText(/Checking whether your recording arrived/)
    ).toBeNull();
  });

  it("stops its check when the form goes", async () => {
    mocks.findUploadedJob.mockImplementation(answersOnlyWhenStopped);
    const { view } = await noAnswer();
    await wait(5_000);

    view.unmount();

    expect(mocks.findUploadedJob.mock.calls[0][1].aborted).toBe(true);
  });

  it("says it could not check when its last check failed", async () => {
    mocks.findUploadedJob.mockRejectedValue(new Error("Could not look: 502"));
    await noAnswer();

    await wait(180_000);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("heading").textContent).toBe(
      "We couldn't check whether your recording arrived"
    );
    expect(alert.textContent).toContain(
      "Look in your recordings list before trying again."
    );
  });

  it("looks for it when the request got no answer at all", async () => {
    mocks.uploadRecording.mockRejectedValueOnce(
      new RecordingUploadError(NO_ANSWER)
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AudioUpload onUploaded={vi.fn()} />);
    await user.upload(input(), audio());

    await user.click(button());

    expect(
      await screen.findByText(/Checking whether your recording arrived/)
    ).toBeDefined();
  });

  // As a file moved while the server worked on all of it, whose answer was
  // then lost.
  async function noAnswerThenUnreadable(
    props: Partial<React.ComponentProps<typeof AudioUpload>> = {},
    file = audio()
  ) {
    mocks.uploadRecording.mockImplementationOnce(async (sentFile: File) => {
      unreadable(sentFile);
      throw new RecordingUploadError(NO_ANSWER);
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onUploaded = vi.fn();
    render(<AudioUpload onUploaded={onUploaded} {...props} />);
    await user.upload(input(), file);
    await user.click(button());
    await screen.findByText(/Checking whether your recording arrived/);
    return { user, onUploaded, file, reference: sent().reference };
  }

  it("finds the recording after all when the file can no longer be read once sent", async () => {
    mocks.findUploadedJob.mockResolvedValueOnce(JOB);
    const { onUploaded, file, reference } = await noAnswerThenUnreadable();

    await wait(5_000);

    expect(mocks.findUploadedJob).toHaveBeenCalledWith(
      reference,
      expect.any(AbortSignal)
    );
    expect((await screen.findByRole("status")).textContent).toContain(
      "Your recording was added after all"
    );
    expect(onUploaded).toHaveBeenCalledWith(JOB, file);
  });

  it.each([
    ["found nothing", async () => null],
    [
      "could not be made",
      async () => {
        throw new Error("Could not look: 502");
      },
    ],
  ])("refuses the file on Try again once it can no longer be read, after checks that %s, saying to look for the recording first", async (_label, lookup) => {
    mocks.findUploadedJob.mockImplementation(lookup);
    const { user, reference } = await noAnswerThenUnreadable();
    await wait(180_000);

    await user.click(
      within(screen.getByRole("alert")).getByRole("button", {
        name: "Try again",
      })
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        UNREADABLE_AFTER_NO_ANSWER.message
      )
    );
    expect(
      within(screen.getByRole("alert")).getByText(
        shortReference(reference as string)
      )
    ).toBeDefined();
    expect(mocks.uploadRecording).toHaveBeenCalledTimes(1);
  });

  it("still says to look for the recording first after a later try was refused, as the first may have arrived", async () => {
    mocks.uploadRecording
      .mockRejectedValueOnce(new RecordingUploadError(NO_ANSWER))
      .mockImplementationOnce(async (file: File) => {
        unreadable(file);
        throw new RecordingUploadError(UNAVAILABLE, 502);
      });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AudioUpload onUploaded={vi.fn()} />);
    await user.upload(input(), audio());
    await user.click(button());
    await screen.findByText(/Checking whether your recording arrived/);
    const reference = sent().reference as string;
    await wait(180_000);
    const tryAgain = () =>
      user.click(
        within(screen.getByRole("alert")).getByRole("button", {
          name: "Try again",
        })
      );

    await tryAgain();
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        UNAVAILABLE.message
      )
    );
    await tryAgain();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        UNREADABLE_AFTER_NO_ANSWER.message
      )
    );
    expect(
      within(screen.getByRole("alert")).getByText(shortReference(reference))
    ).toBeDefined();
    expect(mocks.uploadRecording).toHaveBeenCalledTimes(2);
  });

  const caseReferenceField = () =>
    screen.getByLabelText("Case reference") as HTMLInputElement;
  const dateField = () =>
    screen.getByLabelText("Date of the hearing") as HTMLInputElement;
  const tryAgain = (user: UserEvent) =>
    user.click(
      within(screen.getByRole("alert")).getByRole("button", {
        name: "Try again",
      })
    );

  it("holds the date and case reference while it checks, then lets them be changed", async () => {
    await noAnswer(
      { askCaseReference: true, askHearingDate: true },
      recorded()
    );

    expect(button().disabled).toBe(true);
    expect(caseReferenceField().disabled).toBe(true);
    expect(dateField().disabled).toBe(true);
    await wait(180_000);

    expect(caseReferenceField().disabled).toBe(false);
    expect(dateField().disabled).toBe(false);
  });

  it.each([
    [
      "spaces typed at the end of the case reference",
      (user: UserEvent) => user.type(caseReferenceField(), "  "),
    ],
    [
      "a change to the case reference undone",
      (user: UserEvent) => user.type(caseReferenceField(), "9{Backspace}"),
    ],
    [
      "the date changed and changed back",
      async () => {
        fireEvent.change(dateField(), { target: { value: "2026-11-30" } });
        fireEvent.change(dateField(), { target: { value: "2026-12-01" } });
      },
    ],
  ])("tries again with the same reference after %s, as nothing sent has changed", async (_edit, edit) => {
    const { user, reference } = await noAnswer(
      { askCaseReference: true, askHearingDate: true },
      recorded()
    );

    await wait(180_000);
    await edit(user);
    await tryAgain(user);

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent()).toMatchObject({
      hearingDate: "2026-12-01",
      caseReference: "1234567/2024",
      reference,
    });
  });

  it("still says to look for the recording first, with its reference, once the case reference has changed and the file can no longer be read", async () => {
    const { user, reference } = await noAnswerThenUnreadable(
      { askCaseReference: true },
      recorded()
    );

    await wait(180_000);
    await user.type(caseReferenceField(), "A");
    await tryAgain(user);

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        UNREADABLE_AFTER_NO_ANSWER.message
      )
    );
    expect(
      within(screen.getByRole("alert")).getByText(
        shortReference(reference as string)
      )
    ).toBeDefined();
    expect(mocks.uploadRecording).toHaveBeenCalledTimes(1);
  });

  // As when the page reads its flags again between tries.
  it.each([
    ["comes to be asked for", false, true],
    ["is no longer asked for", true, false],
  ])("tries again with the same reference when the date %s between tries", async (_change, askedFirst, askedThen) => {
    const { user, view, onUploaded, reference } = await noAnswer(
      { askCaseReference: true, askHearingDate: askedFirst },
      recorded()
    );
    await wait(180_000);

    view.rerender(
      <AudioUpload
        onUploaded={onUploaded}
        askCaseReference
        askHearingDate={askedThen}
      />
    );
    await tryAgain(user);

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent()).toMatchObject({
      hearingDate: askedThen ? "2026-12-01" : undefined,
      reference,
    });
  });

  it("goes back to the first reference once the case reference is put back after another was tried", async () => {
    const { user, reference } = await noAnswer(
      { askCaseReference: true },
      recorded()
    );
    await wait(180_000);
    mocks.uploadRecording.mockRejectedValueOnce(
      new RecordingUploadError(UNAVAILABLE, 502)
    );

    await user.type(caseReferenceField(), "A");
    await tryAgain(user);
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        UNAVAILABLE.message
      )
    );
    const other = sent().reference;
    await user.type(caseReferenceField(), "{Backspace}");
    await tryAgain(user);

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(3));
    expect(other).not.toBe(reference);
    expect(sent()).toMatchObject({ caseReference: "1234567/2024", reference });
  });

  it("still says to look for the recording first, with the lost reference, after a try with another case reference was refused and the file can no longer be read", async () => {
    const { user, reference } = await noAnswer(
      { askCaseReference: true },
      recorded()
    );
    await wait(180_000);
    mocks.uploadRecording.mockImplementationOnce(async (sentFile: File) => {
      unreadable(sentFile);
      throw new RecordingUploadError(UNAVAILABLE, 502);
    });

    await user.type(caseReferenceField(), "A");
    await tryAgain(user);
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        UNAVAILABLE.message
      )
    );
    await tryAgain(user);

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        UNREADABLE_AFTER_NO_ANSWER.message
      )
    );
    expect(
      within(screen.getByRole("alert")).getByText(
        shortReference(reference as string)
      )
    ).toBeDefined();
    expect(mocks.uploadRecording).toHaveBeenCalledTimes(2);
  });

  it("moves the focus to what it found, while the user has not moved it", async () => {
    await noAnswer();

    await wait(180_000);

    const alert = screen.getByRole("alert");
    expect(document.activeElement).toBe(within(alert).getByRole("heading"));
  });

  it("leaves the focus where the user has put it since, and says what it found all the same", async () => {
    mocks.uploadRecording.mockRejectedValueOnce(
      new RecordingUploadError(NO_ANSWER, 504)
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(
      <>
        <input aria-label="Notes" />
        <AudioUpload onUploaded={vi.fn()} />
      </>
    );
    await user.upload(input(), audio());
    await user.click(button());
    await screen.findByText(/Checking whether your recording arrived/);
    const notes = screen.getByLabelText("Notes");
    notes.focus();

    await wait(180_000);

    expect(
      within(screen.getByRole("alert")).getByRole("heading").textContent
    ).toBe("The recording has not been added");
    expect(document.activeElement).toBe(notes);
  });

  it("stops checking once another file is chosen", async () => {
    const { user } = await noAnswer();

    await user.upload(input(), audio("day3.mp3"));
    await wait(30_000);

    expect(mocks.findUploadedJob).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stops checking once the form has gone", async () => {
    const { view } = await noAnswer();

    view.unmount();
    await wait(30_000);

    expect(mocks.findUploadedJob).not.toHaveBeenCalled();
  });
});

describe("AudioUpload while uploading", () => {
  it("is busy from the press, so that a second press sends nothing", async () => {
    let lengthRead: (seconds: number | undefined) => void = () => undefined;
    mocks.readAudioDurationSeconds.mockReturnValue(
      new Promise((resolve) => {
        lengthRead = resolve;
      })
    );
    const onBusyChange = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} onBusyChange={onBusyChange} />);

    await user.upload(input(), audio());
    await screen.findByText("Selected: day2.mp3");
    fireEvent.click(button());
    const busy = button("Uploading…");
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    lengthRead(60);

    await waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(false));
    expect(mocks.uploadRecording).toHaveBeenCalledTimes(1);
    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
  });

  it("asks before the page is closed or reloaded", async () => {
    let answer: (job: TranscriptionJob) => void = () => undefined;
    mocks.uploadRecording.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);
    await user.upload(input(), audio());
    expect(leave()).toBe(false);

    await user.click(button());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(leave()).toBe(true);

    await act(async () => answer(JOB));
    expect(leave()).toBe(false);
  });

  it("puts the focus back on the file chooser after a success, ready for the next recording", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={vi.fn()} />);
    await user.upload(input(), audio());

    await user.click(button());

    await waitFor(() => expect(document.activeElement).toBe(chooser()));
  });

  it("lets the page be left once the recording is added, while the list is read again", async () => {
    let listed: () => void = () => undefined;
    const onUploaded = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          listed = resolve;
        })
    );
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={onUploaded} />);
    await user.upload(input(), audio());

    await user.click(button());
    await waitFor(() => expect(onUploaded).toHaveBeenCalled());

    expect(button("Uploading…").disabled).toBe(true);
    expect(leave()).toBe(false);
    await act(async () => listed());
  });

  it("passes the job on, with the file, and clears the choice", async () => {
    const onUploaded = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUploaded={onUploaded} hearingId="hearing-1" />);
    const file = audio();

    await user.upload(input(), file);
    await user.click(button());

    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(JOB, file));
    expect(sent()).toMatchObject({ hearingId: "hearing-1" });
    expect(screen.queryByText(/Selected:/)).toBeNull();
    expect(button().disabled).toBe(true);
  });
});

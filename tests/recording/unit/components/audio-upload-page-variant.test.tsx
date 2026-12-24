import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";
import type { TranscriptionJob } from "@/lib/recording/types";
import { NOT_AUDIO } from "@/lib/recording/upload-failure";
import type { UploadHearing } from "@/lib/recording/upload-recording";

// DIAAT-560b: the seams of `AudioUpload` that the Add a recording page uses
// (variant "page", initialCaseReference, targetReference, onDetailsChange,
// beforeSend, the hearing in the upload reference). The refusals and the
// follow-up after a lost answer are the live component's and have their own
// tests (audio-upload.test.tsx, which passes unchanged); here they are only
// checked to reach the new markup.

const mocks = vi.hoisted(() => ({
  uploadRecording: vi.fn(),
  findUploadedJob: vi.fn(),
  readAudioDurationSeconds: vi.fn(),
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
const HEARING = "11111111-1111-4111-8111-111111111111";
const OTHER_HEARING = "22222222-2222-4222-8222-222222222222";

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
const drop = (...files: File[]) =>
  fireEvent.change(input(), { target: { files } });
const sent = (call = -1): UploadHearing =>
  mocks.uploadRecording.mock.calls.at(call)?.[1];
const submit = () =>
  screen.getByRole("button", { name: "Upload and transcribe" });
const caseReferenceField = () =>
  screen.getByLabelText("Case reference") as HTMLInputElement;

function renderPage(
  props: Partial<React.ComponentProps<typeof AudioUpload>> = {}
) {
  return render(
    <AudioUpload
      variant="page"
      askCaseReference
      submitLabel="Upload and transcribe"
      cancelHref="/hearings"
      onUploaded={vi.fn()}
      {...props}
    />
  );
}

beforeEach(() => {
  document.title = "Add a recording – BenchNotes";
  mocks.uploadRecording.mockReset().mockResolvedValue(JOB);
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

describe("AudioUpload page variant: choosing a file", () => {
  it("has a real Choose file button, reached by Tab, that opens the chooser", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(HTMLInputElement.prototype, "click");
    renderPage();

    const choose = screen.getByRole("button", { name: "Choose file" });
    expect(choose.tagName).toBe("BUTTON");
    // The area around the button is not a second control.
    expect(input().parentElement?.getAttribute("tabindex")).toBeNull();
    await user.tab();
    expect(document.activeElement).toBe(choose);

    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalled();
    open.mockRestore();
  });

  it("moves focus to the reference when the chosen file replaces the button, and says what was chosen", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Choose file" })
    );
    // The file dialog gives focus back to the button; choosing swaps the button out.
    drop(recorded());

    await screen.findAllByText(/audiostream0000_ABC1-000-1234567-2024/);
    expect(document.activeElement).toBe(caseReferenceField());
    expect(document.activeElement).not.toBe(document.body);
    expect(
      screen.getAllByRole("status").map((each) => each.textContent)
    ).toContain(
      "Chosen: audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4, 1 KB"
    );

    // Choosing another file keeps the one button, and focus stays on it.
    const another = screen.getByRole("button", {
      name: "Choose a different file",
    });
    another.focus();
    drop(audio("second.mp3"));
    await screen.findAllByText("second.mp3");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Choose a different file" })
    );
  });

  it("leaves focus where the user has put it when a file is dropped", async () => {
    renderPage();
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();

    drop(audio());
    await screen.findAllByText("day2.mp3");

    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("describes the button by the formats and the API's longest recording", () => {
    renderPage();

    const choose = screen.getByRole("button", { name: "Choose file" });
    const hint = document.getElementById("fmt-h");
    expect(choose.getAttribute("aria-describedby")).toBe("fmt-h");
    // The size limit is not known until it has been read: the hint leaves it out.
    expect(hint?.textContent).toBe(
      "MP3, M4A, WAV, MP4, OGG or FLAC · recordings up to 4 hours"
    );
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Drop an audio file here, or choose one",
      })
    ).toBeDefined();
    expect(
      screen.getByText(/MP3 or M4A files are much smaller than WAV/)
    ).toBeDefined();
  });

  it("says the size limit once it is read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ max_upload_bytes: 1024 ** 3 }),
      }))
    );
    renderPage();

    await waitFor(() =>
      expect(document.getElementById("fmt-h")?.textContent).toContain(
        "up to 1 GB · recordings up to 4 hours"
      )
    );
  });

  it("shows the file, then the case reference from its name, editable, and no date unless asked", async () => {
    const user = userEvent.setup();
    renderPage();

    drop(recorded());

    // The name is in the file row and in the status that says what was chosen.
    expect(
      await screen.findAllByText(/audiostream0000_ABC1-000-1234567-2024/)
    ).toHaveLength(2);
    expect(caseReferenceField().value).toBe("1234567/2024");
    expect(caseReferenceField().getAttribute("maxlength")).toBe("200");
    expect(
      screen.getByText("Filled in from the file name. You can change it.")
    ).toBeDefined();
    expect(screen.queryByLabelText("Date of the hearing")).toBeNull();

    await user.clear(caseReferenceField());
    await user.type(caseReferenceField(), "PA/99999/2026");
    expect(caseReferenceField().value).toBe("PA/99999/2026");
  });

  it("names the file's length and date when they are known", async () => {
    mocks.readAudioDurationSeconds.mockResolvedValue(9360);
    renderPage();

    drop(recorded());

    expect(await screen.findByText(/2h 36m 0s/)).toBeDefined();
    expect(screen.getByText(/recorded 1 December 2026/)).toBeDefined();
  });

  it("leaves the length and the date out when the file does not say", async () => {
    renderPage();

    drop(audio());

    const facts = await screen.findByText(/^1 KB/);
    expect(facts.textContent).toBe("1 KB");
  });

  it("Choose a different file goes back to the chooser", async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(HTMLInputElement.prototype, "click");
    renderPage();
    drop(audio());

    await user.click(
      await screen.findByRole("button", { name: "Choose a different file" })
    );

    expect(open).toHaveBeenCalled();
    open.mockRestore();
  });

  it("asks for the date with where it comes from: the file, else today", async () => {
    renderPage({ askHearingDate: true });

    drop(recorded());
    expect(
      await screen.findByText("Taken from the file: 1 December 2026")
    ).toBeDefined();
    expect(
      (screen.getByLabelText("Date of the hearing") as HTMLInputElement).value
    ).toBe("2026-12-01");

    drop(audio());
    expect(await screen.findByText("Today unless you change it")).toBeDefined();
  });

  it("starts from the reference it is given instead of the one in the name", async () => {
    renderPage({ initialCaseReference: "PA/00001/2026" });

    drop(recorded());

    await screen.findByLabelText("Case reference");
    expect(caseReferenceField().value).toBe("PA/00001/2026");
  });
});

describe("AudioUpload page variant: a hearing that is added to", () => {
  it("says the hearing is not renamed when another reference is typed, and sends none", async () => {
    const user = userEvent.setup();
    renderPage({
      hearingId: HEARING,
      initialCaseReference: "PA/00001/2026",
      targetReference: "PA/00001/2026",
    });

    drop(audio());
    await screen.findByLabelText("Case reference");
    // Not while it is the hearing's own.
    expect(screen.queryByText(/does not rename that hearing/)).toBeNull();

    await user.clear(caseReferenceField());
    await user.type(caseReferenceField(), "PA/99999/2026");
    expect(
      screen.getByText(
        "This recording will be added to PA/00001/2026. Changing this does not rename that hearing."
      )
    ).toBeDefined();
    expect(caseReferenceField().getAttribute("aria-describedby")).toContain(
      screen.getByText(/does not rename that hearing/).id
    );

    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    // The upload route refuses both together; the hearing keeps its reference.
    expect(sent().hearingId).toBe(HEARING);
    expect(sent().caseReference).toBeUndefined();
  });

  it("sends the reference when no hearing is chosen", async () => {
    const user = userEvent.setup();
    renderPage();

    drop(recorded());
    await screen.findByLabelText("Case reference");
    await user.click(submit());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(sent().hearingId).toBeUndefined();
    expect(sent().caseReference).toBe("1234567/2024");
  });

  it("keeps one upload reference for a retry to the same hearing, and uses another for a different hearing", async () => {
    const user = userEvent.setup();
    mocks.uploadRecording.mockRejectedValue(
      Object.assign(new Error("down"), { name: "RecordingUploadError" })
    );
    const view = renderPage({ hearingId: HEARING });
    drop(audio());
    await screen.findByLabelText("Case reference");

    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(submit()).toHaveProperty("disabled", false));
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(sent(1).reference).toBe(sent(0).reference);
    expect(sent(0).reference).toBeTruthy();

    view.rerender(
      <AudioUpload
        variant="page"
        askCaseReference
        submitLabel="Upload and transcribe"
        onUploaded={vi.fn()}
        hearingId={OTHER_HEARING}
      />
    );
    await waitFor(() => expect(submit()).toHaveProperty("disabled", false));
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(3));
    expect(sent(2).hearingId).toBe(OTHER_HEARING);
    expect(sent(2).reference).not.toBe(sent(0).reference);
  });
});

describe("AudioUpload page variant: the error summary", () => {
  it("an empty reference gives the summary, focuses it, names the page 'Error: ' and sends nothing", async () => {
    const user = userEvent.setup();
    renderPage({ referenceLabel: "Appeal number" });
    drop(audio());
    await user.clear(await screen.findByLabelText("Appeal number"));

    await user.click(submit());

    const summary = await screen.findByRole("alert");
    expect(within(summary).getByRole("heading").textContent).toBe(
      "There's a problem"
    );
    expect(document.activeElement).toBe(summary);
    const link = within(summary).getByRole("link", {
      name: "Enter the appeal number",
    });
    // The same words beside the field, with the field marked invalid.
    expect(
      screen.getAllByText("Enter the appeal number", { exact: false }).length
    ).toBeGreaterThan(1);
    const field = screen.getByLabelText("Appeal number");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.title).toBe("Error: Add a recording – BenchNotes");
    expect(mocks.uploadRecording).not.toHaveBeenCalled();

    await user.click(link);
    expect(document.activeElement).toBe(field);
  });

  it("the title is put back and the summary goes once the reference is typed", async () => {
    const user = userEvent.setup();
    renderPage();
    drop(audio());
    await user.clear(await screen.findByLabelText("Case reference"));
    await user.click(submit());
    await screen.findByRole("alert");

    await user.type(caseReferenceField(), "PA/1/2026");

    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("Add a recording – BenchNotes");
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
  });

  it("an invalid date is in the summary too, with the reference's problem, instead of a toast", async () => {
    const user = userEvent.setup();
    renderPage({ askHearingDate: true });
    drop(audio());
    const date = await screen.findByLabelText("Date of the hearing");
    await user.clear(screen.getByLabelText("Case reference"));
    fireEvent.change(date, { target: { value: "" } });

    await user.click(submit());

    const summary = await screen.findByRole("alert");
    expect(
      within(summary)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Enter the case reference", "Enter the date of the hearing"]);
    await user.click(
      within(summary).getByRole("link", {
        name: "Enter the date of the hearing",
      })
    );
    expect(document.activeElement).toBe(date);
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
  });

  it("does not disable the button because a field is empty", async () => {
    renderPage();
    drop(audio());
    await screen.findByLabelText("Case reference");

    expect(submit()).toHaveProperty("disabled", false);
  });
});

describe("AudioUpload page variant: onDetailsChange and beforeSend", () => {
  it("tells the page about the file, the reference and the date as they change", async () => {
    const onDetailsChange = vi.fn();
    const user = userEvent.setup();
    renderPage({ askHearingDate: true, onDetailsChange });
    expect(onDetailsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ file: null, caseReference: "" })
    );

    const file = recorded();
    drop(file);
    await waitFor(() =>
      expect(onDetailsChange).toHaveBeenLastCalledWith({
        file,
        caseReference: "1234567/2024",
        hearingDate: "2026-12-01",
      })
    );

    await user.clear(caseReferenceField());
    await user.type(caseReferenceField(), "X");
    expect(onDetailsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ caseReference: "X" })
    );
    fireEvent.change(screen.getByLabelText("Date of the hearing"), {
      target: { value: "2026-11-30" },
    });
    expect(onDetailsChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ hearingDate: "2026-11-30" })
    );
  });

  it("a message from beforeSend is shown in the summary and beside the choice, and nothing is sent", async () => {
    const user = userEvent.setup();
    const beforeSend = vi.fn(() => "Choose whether this is another day");
    renderPage({
      beforeSend,
      detailsExtra: (
        <label>
          <input type="radio" name="choice" /> A choice
        </label>
      ),
    });
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    const summary = await screen.findByRole("alert");
    const link = within(summary).getByRole("link", {
      name: "Choose whether this is another day",
    });
    expect(beforeSend).toHaveBeenCalledTimes(1);
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    expect(
      screen.getAllByText("Choose whether this is another day").length
    ).toBe(2);
    // The link goes to the first control of what the page put there.
    await user.click(link);
    expect(document.activeElement).toBe(screen.getByRole("radio"));
  });

  it("sends once beforeSend has nothing to say", async () => {
    const user = userEvent.setup();
    renderPage({ beforeSend: () => null });
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
  });
});

describe("AudioUpload page variant: refusals and progress reach the new markup", () => {
  it("refuses a wrong type before sending, with the live message, and Dismiss goes back to Choose file", async () => {
    const user = userEvent.setup();
    renderPage();

    drop(new File(["x"], "notes.txt", { type: "text/plain" }));

    const message = await screen.findByRole("alert");
    expect(within(message).getByRole("heading", { level: 2 }).textContent).toBe(
      NOT_AUDIO.title
    );
    expect(message.textContent).toContain(NOT_AUDIO.message);
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(message).getByRole("heading", { level: 2 })
      )
    );

    await user.click(within(message).getByRole("button", { name: "Dismiss" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Choose file" })
    );
  });

  it("knows a ZIP renamed as audio by its first bytes and never sends it", async () => {
    renderPage();

    drop(
      new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0])], "day1.mp3", {
        type: "audio/mpeg",
      })
    );

    const message = await screen.findByRole("alert");
    expect(message.textContent).toContain("ZIP or other compressed file");
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
  });

  it("shows an unmoving 'Uploading…' status and asks to keep the page open while it sends", async () => {
    const user = userEvent.setup();
    let finish: (job: TranscriptionJob) => void = () => undefined;
    mocks.uploadRecording.mockReturnValue(
      new Promise<TranscriptionJob>((resolve) => {
        finish = resolve;
      })
    );
    const onBusyChange = vi.fn();
    renderPage({ onBusyChange });
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    const button = await screen.findByRole("button", { name: "Uploading…" });
    expect(button).toHaveProperty("disabled", true);
    expect(
      screen.getByText("Keep this page open until it has uploaded.")
    ).toBeDefined();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(onBusyChange).toHaveBeenLastCalledWith(true);

    await act(async () => finish(JOB));
    expect(onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it("hands the job to the page when it is added", async () => {
    const user = userEvent.setup();
    const onUploaded = vi.fn();
    renderPage({ onUploaded });
    const file = recorded();
    drop(file);
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(JOB, file));
  });
});

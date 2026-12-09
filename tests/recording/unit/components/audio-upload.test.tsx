import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";

describe("AudioUpload dropzone", () => {
  it("tells the user the longest recording and which formats suit long ones", () => {
    render(<AudioUpload onUpload={vi.fn()} uploading={false} />);

    expect(screen.getByText(/up to 4 hours/i)).toBeDefined();
    expect(
      screen.getByText(/MP3 or M4A files are much smaller than WAV/i)
    ).toBeDefined();
  });

  it("still lists the supported formats", () => {
    render(<AudioUpload onUpload={vi.fn()} uploading={false} />);

    expect(
      screen.getByText(/MP3, WAV, MP4, M4A, OGG, FLAC supported/)
    ).toBeDefined();
  });
});

// DIAAT-428: the date of the hearing day the recording is of.
describe("AudioUpload hearing date", () => {
  const file = () => new File(["bytes"], "day2.mp3", { type: "audio/mpeg" });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not ask for a date unless told to, and sends none", async () => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUpload={onUpload} />);

    expect(screen.queryByLabelText("Date of the hearing")).toBeNull();
    await user.upload(screen.getByLabelText("Audio file input"), file());
    await user.click(
      screen.getByRole("button", { name: "Transcribe a recording" })
    );

    expect(onUpload).toHaveBeenCalledWith(expect.any(File));
    expect(onUpload.mock.calls[0]).toHaveLength(1);
  });

  it("asks for the date, today in London unless changed, and sends it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-01T23:30:00Z"));
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(
      <AudioUpload
        onUpload={onUpload}
        askHearingDate
        submitLabel="Add to this hearing"
      />
    );

    const date = screen.getByLabelText(
      "Date of the hearing"
    ) as HTMLInputElement;
    expect(date.value).toBe("2026-07-02");
    await user.upload(screen.getByLabelText("Audio file input"), file());
    await user.click(
      screen.getByRole("button", { name: "Add to this hearing" })
    );
    expect(onUpload).toHaveBeenLastCalledWith(expect.any(File), "2026-07-02");

    fireEvent.change(date, { target: { value: "2026-06-30" } });
    await user.click(
      screen.getByRole("button", { name: "Add to this hearing" })
    );
    expect(onUpload).toHaveBeenLastCalledWith(expect.any(File), "2026-06-30");
  });

  it("does not send without a date", async () => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUpload={onUpload} askHearingDate />);

    fireEvent.change(screen.getByLabelText("Date of the hearing"), {
      target: { value: "" },
    });
    await user.upload(screen.getByLabelText("Audio file input"), file());
    await user.click(
      screen.getByRole("button", { name: "Transcribe a recording" })
    );

    expect(onUpload).not.toHaveBeenCalled();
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

  afterEach(() => {
    vi.useRealTimers();
  });

  it("takes the date the name gives, says so, and sends it", async () => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUpload={onUpload} askHearingDate />);

    await user.upload(
      screen.getByLabelText("Audio file input"),
      named("2026-07-01-23.30.00.000")
    );

    expect(dateField().value).toBe("2026-07-02");
    const note = screen.getByRole("status");
    expect(note.textContent).toBe("Taken from the file’s name: 2 July 2026.");
    expect(dateField().getAttribute("aria-describedby")).toBe(note.id);
    await user.click(
      screen.getByRole("button", { name: "Transcribe a recording" })
    );
    expect(onUpload).toHaveBeenCalledWith(expect.any(File), "2026-07-02");
  });

  it("goes back to today for a file whose name gives no date", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T10:00:00Z"));
    const user = userEvent.setup();
    render(<AudioUpload onUpload={vi.fn()} askHearingDate />);

    const input = screen.getByLabelText("Audio file input");
    await user.upload(input, named("2026-12-01-14.05.30.000"));
    expect(dateField().value).toBe("2026-12-01");
    await user.upload(
      input,
      new File(["bytes"], "day2.mp3", { type: "audio/mpeg" })
    );

    expect(dateField().value).toBe("2026-12-07");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("keeps a date the user typed, and a name with no date leaves it", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUpload={vi.fn()} askHearingDate />);

    const input = screen.getByLabelText("Audio file input");
    await user.upload(input, named("2026-12-01-14.05.30.000"));
    fireEvent.change(dateField(), { target: { value: "2026-11-30" } });
    expect(screen.getByRole("status").textContent).toBe("");

    await user.upload(
      input,
      new File(["bytes"], "day2.mp3", { type: "audio/mpeg" })
    );
    expect(dateField().value).toBe("2026-11-30");
  });

  it("goes back to the date typed once a chosen name stops giving one", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUpload={vi.fn()} askHearingDate />);

    const input = screen.getByLabelText("Audio file input");
    fireEvent.change(dateField(), { target: { value: "2026-11-30" } });
    await user.upload(input, named("2026-12-01-14.05.30.000"));
    expect(dateField().value).toBe("2026-12-01");
    await user.upload(
      input,
      new File(["bytes"], "day2.mp3", { type: "audio/mpeg" })
    );

    expect(dateField().value).toBe("2026-11-30");
  });

  it("takes the date of another file whose name gives one, over a date typed", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUpload={vi.fn()} askHearingDate />);

    fireEvent.change(dateField(), { target: { value: "2026-11-30" } });
    await user.upload(
      screen.getByLabelText("Audio file input"),
      named("2026-12-01-14.05.30.000")
    );

    expect(dateField().value).toBe("2026-12-01");
    expect(screen.getByRole("status").textContent).toBe(
      "Taken from the file’s name: 1 December 2026."
    );
  });
});

// DIAAT-459: the hearing's case reference, filled in from the file's name.
describe("AudioUpload case reference", () => {
  const recorded = () =>
    new File(
      ["bytes"],
      "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
      { type: "video/mp4" }
    );
  const field = () =>
    screen.getByLabelText("Case reference") as HTMLInputElement;
  const submit = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole("button", { name: "Transcribe a recording" }));

  it("is asked for once a file is chosen, filled in from its name, and sent", async () => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUpload={onUpload} askCaseReference />);

    expect(screen.queryByLabelText("Case reference")).toBeNull();
    await user.upload(screen.getByLabelText("Audio file input"), recorded());

    expect(field().value).toBe("1234567/2024");
    expect(field().getAttribute("aria-describedby")).toBe(
      screen.getByText("Filled in from the file name. You can change it.").id
    );
    await submit(user);
    expect(onUpload).toHaveBeenCalledWith(
      expect.any(File),
      undefined,
      "1234567/2024"
    );
  });

  it("sends what is typed, less the spaces at its ends, with the date", async () => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUpload={onUpload} askCaseReference askHearingDate />);

    await user.upload(screen.getByLabelText("Audio file input"), recorded());
    await user.clear(field());
    await user.type(field(), "  PA/12345/2026 ");
    await submit(user);

    expect(onUpload).toHaveBeenCalledWith(
      expect.any(File),
      "2026-12-01",
      "PA/12345/2026"
    );
  });

  it("is filled in again from the next file chosen", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUpload={vi.fn()} askCaseReference />);

    const input = screen.getByLabelText("Audio file input");
    await user.upload(input, recorded());
    await user.type(field(), " typed");
    await user.upload(
      input,
      new File(["bytes"], "PA_50123_2024_hearing.mp3", { type: "audio/mpeg" })
    );

    expect(field().value).toBe("PA/50123/2024/hearing");
  });

  it.each([
    ["", "Enter a case reference"],
    ["x".repeat(201), "Case reference must be 200 characters or fewer"],
  ])("does not send %j, says why and puts the cursor in the field", async (typed, error) => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(<AudioUpload onUpload={onUpload} askCaseReference />);

    await user.upload(screen.getByLabelText("Audio file input"), recorded());
    fireEvent.change(field(), { target: { value: typed } });
    await submit(user);

    expect(onUpload).not.toHaveBeenCalled();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")?.split(" ")).toContain(
      screen.getByText(error).id
    );
    expect(document.activeElement).toBe(field());
  });

  it("forgets the error once another file is chosen", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUpload={vi.fn()} askCaseReference />);

    const input = screen.getByLabelText("Audio file input");
    await user.upload(input, recorded());
    await user.clear(field());
    await submit(user);
    await user.upload(input, recorded());

    expect(screen.queryByText("Enter a case reference")).toBeNull();
    expect(field().getAttribute("aria-invalid")).toBe("false");
  });

  it("puts the error up as an alert, and again as a new one, so that it is read out each time", async () => {
    const user = userEvent.setup();
    render(<AudioUpload onUpload={vi.fn()} askCaseReference />);

    await user.upload(screen.getByLabelText("Audio file input"), recorded());
    await user.clear(field());
    await submit(user);
    const first = screen.getByRole("alert");
    expect(first.textContent).toBe("Error: Enter a case reference");
    await submit(user);

    const again = screen.getByRole("alert");
    expect(again.textContent).toBe("Error: Enter a case reference");
    expect(again).not.toBe(first);
  });
});

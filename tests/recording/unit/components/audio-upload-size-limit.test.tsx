import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";

// A file over the size limit is refused when it is chosen, before any of it is
// sent: the browser keeps sending a body after the server has answered 413, so
// a file over the limit used to be refused only once all of it was uploaded
// (about 15 minutes for 1.1 GB). The limit is GET /api/upload's. The refusal
// stays in the form (DIAAT-460).

vi.mock("@/lib/recording/audio-duration", () => ({
  readAudioDurationSeconds: async () => undefined,
}));

async function refusal(): Promise<string> {
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByRole("heading").textContent).toBe(
    "This file can't be uploaded"
  );
  return alert.textContent ?? "";
}

// Whether the page sent anything to /api/upload but its GET of the limit.
function posted(fetchMock: ReturnType<typeof vi.fn>): boolean {
  return fetchMock.mock.calls.some(
    ([, init]) => (init as RequestInit | undefined)?.method === "POST"
  );
}

const GIB = 1024 ** 3;

function limitIs(response: { ok: boolean; body?: unknown } | "unreachable") {
  const fetchMock = vi.fn(async (..._args: unknown[]) => {
    if (response === "unreachable") throw new TypeError("fetch failed");
    return { ok: response.ok, json: async () => response.body };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// A file of the given size without allocating it.
function fileOfSize(size: number, name = "hearing.mp3") {
  const file = new File(["x"], name, { type: "audio/mpeg" });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

function choose(file: File) {
  const input = screen.getByLabelText("Audio file input");
  fireEvent.change(input, { target: { files: [file] } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the dropzone's size check", () => {
  it("asks the web server for the limit once", async () => {
    const fetchMock = limitIs({ ok: true, body: { max_upload_bytes: GIB } });
    render(<AudioUpload onUploaded={vi.fn()} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/upload");
  });

  it("refuses a file over the limit when it is chosen, naming the limit, and never offers it for upload", async () => {
    const fetchMock = limitIs({ ok: true, body: { max_upload_bytes: GIB } });
    render(<AudioUpload onUploaded={vi.fn()} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await screen.findByText(/recordings up to/i);
    // Let the limit land in the component.
    await waitFor(() => expect(fetchMock).toHaveReturned());
    await new Promise((resolve) => setTimeout(resolve));

    choose(fileOfSize(GIB + 1));

    expect(await refusal()).toMatch(/limit is 1 GB/);
    expect(screen.queryByText(/Selected:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /transcribe/i }));
    expect(posted(fetchMock)).toBe(false);
  });

  it("takes a file at exactly the limit", async () => {
    const fetchMock = limitIs({ ok: true, body: { max_upload_bytes: GIB } });
    render(<AudioUpload onUploaded={vi.fn()} />);
    await waitFor(() => expect(fetchMock).toHaveReturned());
    await new Promise((resolve) => setTimeout(resolve));

    choose(fileOfSize(GIB));

    expect(await screen.findByText(/Selected: hearing\.mp3/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("follows a limit other than 1 GiB (a web pod with MAX_UPLOAD_BYTES set)", async () => {
    const fetchMock = limitIs({
      ok: true,
      body: { max_upload_bytes: 512 * 1024 * 1024 },
    });
    render(<AudioUpload onUploaded={vi.fn()} />);
    await waitFor(() => expect(fetchMock).toHaveReturned());
    await new Promise((resolve) => setTimeout(resolve));

    choose(fileOfSize(600 * 1024 * 1024));

    expect(await refusal()).toMatch(/limit is 512 MB/);
  });

  it("does not check a file when the limit could not be read (the server still refuses it)", async () => {
    for (const response of [
      "unreachable" as const,
      { ok: false },
      { ok: true, body: { max_upload_bytes: "big" } },
      { ok: true, body: { max_upload_bytes: 0 } },
      { ok: true, body: {} },
    ]) {
      const fetchMock = limitIs(response);
      const { unmount } = render(<AudioUpload onUploaded={vi.fn()} />);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve));

      choose(fileOfSize(5 * GIB, "huge.mp3"));

      expect(await screen.findByText(/Selected: huge\.mp3/)).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
      unmount();
    }
  });

  it("refuses at submit a file chosen before the limit was known", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<AudioUpload onUploaded={vi.fn()} />);

    choose(fileOfSize(2 * GIB, "late.mp3"));
    expect(await screen.findByText(/Selected: late\.mp3/)).toBeTruthy();

    answer({ ok: true, json: async () => ({ max_upload_bytes: GIB }) });
    await new Promise((resolve) => setTimeout(resolve));
    fireEvent.click(screen.getByRole("button", { name: /transcribe/i }));

    expect(await refusal()).toMatch(/limit is 1 GB/);
    expect(posted(fetchMock)).toBe(false);
    expect(screen.queryByText(/Selected:/)).toBeNull();
  });
});

// DIAAT-459: a refused file takes its name's date with it.
describe("the date of a refused file", () => {
  it("goes back to the date typed when a file over the limit follows a named one", async () => {
    const fetchMock = limitIs({ ok: true, body: { max_upload_bytes: GIB } });
    render(<AudioUpload onUploaded={vi.fn()} askHearingDate />);
    await waitFor(() => expect(fetchMock).toHaveReturned());
    await new Promise((resolve) => setTimeout(resolve));
    const date = screen.getByLabelText(
      "Date of the hearing"
    ) as HTMLInputElement;
    fireEvent.change(date, { target: { value: "2026-11-30" } });

    choose(
      fileOfSize(10, "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp3")
    );
    await waitFor(() => expect(date.value).toBe("2026-12-01"));
    choose(fileOfSize(GIB + 1));

    await refusal();
    expect(date.value).toBe("2026-11-30");
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.queryByText(/Selected:/)).toBeNull();
  });
});

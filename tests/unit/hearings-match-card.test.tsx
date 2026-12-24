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
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";

// DIAAT-560c, D5: the smart match card on Add a recording. It offers; it never
// links by itself (no radio is chosen for the judge); declining is remembered
// per file; it needs the multi-day flag and a new hearing (not a target).

// user-event's arrow-key walk through a radio group asks for `CSS.escape`, which jsdom lacks.
if (typeof CSS === "undefined") {
  (globalThis as { CSS?: unknown }).CSS = {};
}
if (!CSS.escape) {
  CSS.escape = (value: string) => value.replace(/[^\w-]/g, "\\$&");
}

// ─── mocks ────────────────────────────────────────────────────────────────────

let multiDay = true;
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: () => true,
  useRuntimeFlags: () => ({ redesignManageLoaded: true }),
  useMultiDayHearings: () => multiDay,
  useMaxRecordingSeconds: () => 4 * 3600,
  useRecordingLimitSeconds: () => 4 * 3600,
  useHearingWorkspace: () => false,
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: () => true }),
}));
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: { name: "Immigration and Asylum Chamber" },
    hasHearingRecordings: true,
    wording: (key: string) => (key === "records.column_title" ? "Title" : key),
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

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

import { AddRecordingPage } from "@/components/hearings/add-recording/add-recording-page";
import { declinedKey } from "@/lib/hearings/match";
import type { TranscriptionJob } from "@/lib/recording/types";
import { toastStore } from "@/lib/toast";

// ─── fixtures ─────────────────────────────────────────────────────────────────

const JOB = { id: "job-1", hearingId: "h-1" } as TranscriptionJob;

const day = (n: number, date: string) => ({
  jobId: `j${n}`,
  dayNumber: n,
  hearingDate: date,
  audioFileName: `d${n}.mp3`,
  status: "COMPLETED",
  progressPercent: 100,
  uploadedAt: "2026-12-01T10:00:00Z",
});

const summary = (
  id: string,
  caseReference: string,
  days: ReturnType<typeof day>[],
  updatedAt = "2026-12-02T10:00:00Z"
) => ({
  id,
  caseReference,
  tribunal: "IAC",
  status: "COMPLETED",
  updatedAt,
  dayCount: days.length,
  daysComplete: days.length,
  daysFailed: 0,
  days,
});

let hearings: ReturnType<typeof summary>[];
let listFetches: number;

const FILE_AT = 1_700_000_000_000;
const audio = (name = "PA-01234-2026 day3.mp3") =>
  new File(["bytes"], name, { type: "audio/mpeg", lastModified: FILE_AT });
const drop = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText("Audio file input"), {
    target: { files },
  });
const submit = () =>
  screen.getByRole("button", { name: "Upload and transcribe" });
const reference = () => screen.getByLabelText("Case reference");

async function chooseFileWithReference(
  value: string,
  file: File = audio("recording.mp3")
) {
  drop(file);
  const field = (await screen.findByLabelText(
    "Case reference"
  )) as HTMLInputElement;
  fireEvent.change(field, { target: { value } });
  return field;
}

const card = () => screen.queryByRole("group", { name: /This looks like/ });
const findCard = () => screen.findByRole("group", { name: /This looks like/ });

beforeEach(() => {
  multiDay = true;
  sessionStorage.clear();
  toastStore.reset();
  document.title = "Add a recording – BenchNotes";
  hearings = [
    summary("h-1", "PA/01234/2026", [
      day(1, "2026-12-01"),
      day(2, "2026-12-02"),
    ]),
  ];
  listFetches = 0;
  mocks.uploadRecording.mockReset().mockResolvedValue(JOB);
  mocks.findUploadedJob.mockReset().mockResolvedValue(null);
  mocks.readAudioDurationSeconds.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (/\/api\/hearings(\?|$)/.test(url)) {
        listFetches += 1;
        return { ok: true, status: 200, json: async () => ({ hearings }) };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ─── the card ─────────────────────────────────────────────────────────────────

describe("Smart match card", () => {
  it("offers the next day of a hearing with that reference, with nothing chosen", async () => {
    const { container } = render(<AddRecordingPage />);
    await chooseFileWithReference("pa_01234_2026");

    const group = await findCard();
    expect(
      within(group).getByText("This looks like PA/01234/2026")
    ).toBeDefined();
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => (r as HTMLInputElement).checked)).toEqual([
      false,
      false,
    ]);
    expect(
      within(group).getByRole("radio", {
        name: /Add as day 3 of PA\/01234\/2026/,
      })
    ).toBeDefined();
    expect(within(group).getByText("already has 2 days")).toBeDefined();
    expect(
      within(group).getByRole("radio", { name: /It’s a different hearing/ })
    ).toBeDefined();
    expect(
      within(group).getByText("Create a new hearing for this recording")
    ).toBeDefined();
    expectNoDuplicateIds(container);
    expectAccessibleNames(container);
  });

  it("says one day in the singular", async () => {
    hearings = [summary("h-1", "PA/01234/2026", [day(1, "2026-12-01")])];
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await findCard();
    expect(screen.getByText("already has 1 day")).toBeDefined();
    expect(screen.getByText(/Add as day 2 of/)).toBeDefined();
  });

  it("announces itself politely and does not take focus or sit above the field", async () => {
    render(<AddRecordingPage />);
    const field = await chooseFileWithReference("PA/01234/2026");
    field.focus();

    const group = await findCard();
    const status = screen
      .getAllByRole("status")
      .find((el) =>
        el.textContent?.includes(
          "This looks like PA/01234/2026. Choose whether"
        )
      );
    expect(status).toBeDefined();
    expect(status?.contains(group)).toBe(false);
    expect(document.activeElement).toBe(field);
    // Below the fields, so typing is not interrupted by a shift.
    expect(
      field.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("lists several matches, most recently updated first, and lets the judge choose", async () => {
    hearings = [
      summary(
        "old",
        "PA/01234/2026",
        [day(1, "2026-11-02")],
        "2026-11-03T10:00:00Z"
      ),
      summary(
        "new",
        "pa 01234 2026",
        [day(1, "2026-12-01"), day(2, "2026-12-03"), day(3, "2026-12-04")],
        "2026-12-05T10:00:00Z"
      ),
      summary("other", "PA/99999/2026", [day(1, "2026-12-01")]),
    ];
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");

    const group = await findCard();
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(radios[0].closest("label")?.textContent).toContain(
      "Add as day 4 of pa 01234 2026"
    );
    expect(radios[0].closest("label")?.textContent).toContain(
      "1 to 4 Dec 2026 · 3 days"
    );
    expect(radios[1].closest("label")?.textContent).toContain(
      "Add as day 2 of PA/01234/2026"
    );
    expect(radios[1].closest("label")?.textContent).toContain(
      "2 Nov 2026 · 1 day"
    );
    expect(radios[2].closest("label")?.textContent).toContain(
      "It’s a different hearing"
    );
    expect(within(group).queryByText(/PA\/99999/)).toBeNull();
  });

  it("shows nothing when no hearing has that reference", async () => {
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/55555/2026");
    await waitFor(() => expect(listFetches).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(card()).toBeNull();
  });

  it("is not shown, and the list is not read, without the multi-day flag", async () => {
    multiDay = false;
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(card()).toBeNull();
    expect(listFetches).toBe(0);
    // Uploads as before: no hearing to add to.
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(mocks.uploadRecording.mock.calls[0][1].hearingId).toBeUndefined();
  });

  it("recomputes 300 ms after the reference changes", async () => {
    render(<AddRecordingPage />);
    const field = await chooseFileWithReference("PA/55555/2026");
    await waitFor(() => expect(listFetches).toBeGreaterThan(0));

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(field, { target: { value: "PA/01234/2026" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(card()).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    expect(card()).not.toBeNull();

    // And goes again when the reference no longer matches.
    fireEvent.change(field, { target: { value: "PA/01234/2027" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(301);
    });
    expect(card()).toBeNull();
  });
});

// ─── choosing ─────────────────────────────────────────────────────────────────

describe("Smart match card: the choice", () => {
  it("refuses to upload until a choice is made, with a linked, inline error", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    const group = await findCard();

    await user.click(submit());

    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    const message =
      "Choose whether this is another day of PA/01234/2026 or a different hearing";
    const summaryBox = screen.getByRole("alert");
    expect(within(summaryBox).getByText("There's a problem")).toBeDefined();
    const link = within(summaryBox).getByRole("link", { name: message });
    expect(document.title).toBe("Error: Add a recording – BenchNotes");
    // Inline, and the card is described by it.
    const inline = document.getElementById(
      group.getAttribute("aria-describedby") ?? "none"
    );
    expect(inline?.textContent).toContain(message);
    expect(screen.getAllByText(message).length).toBeGreaterThan(1);

    // The link goes to the first radio.
    await user.click(link);
    expect(document.activeElement).toBe(within(group).getAllByRole("radio")[0]);
  });

  it("clears the error when a choice is made, then uploads", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await findCard();
    await user.click(submit());
    expect(screen.getByRole("alert")).toBeDefined();

    await user.click(
      screen.getByRole("radio", { name: /It’s a different hearing/ })
    );
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
  });

  it("sends the hearing and the date when the judge adds it as the next day, and no reference header", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await findCard();
    fireEvent.change(screen.getByLabelText("Date of the hearing"), {
      target: { value: "2026-12-07" },
    });

    await user.click(
      screen.getByRole("radio", { name: /Add as day 3 of PA\/01234\/2026/ })
    );
    await user.click(submit());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    const [, details] = mocks.uploadRecording.mock.calls[0];
    expect(details.hearingId).toBe("h-1");
    expect(details.hearingDate).toBe("2026-12-07");
    expect(details.caseReference).toBeUndefined();
  });

  it("sends no hearing when the judge says it is a different hearing, and remembers that for the file", async () => {
    const user = userEvent.setup();
    const file = audio("recording.mp3");
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026", file);
    await findCard();

    await user.click(
      screen.getByRole("radio", { name: /It’s a different hearing/ })
    );
    expect(sessionStorage.getItem(declinedKey(file))).toBe("pa012342026");
    // The card stays while the choice is made on it.
    expect(card()).not.toBeNull();

    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    const [, details] = mocks.uploadRecording.mock.calls[0];
    expect(details.hearingId).toBeUndefined();
    expect(details.caseReference).toBe("PA/01234/2026");
  });

  it("does not ask again when the same file is chosen again with the same reference", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026", audio("recording.mp3"));
    await findCard();
    await user.click(
      screen.getByRole("radio", { name: /It’s a different hearing/ })
    );
    unmount();

    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026", audio("recording.mp3"));
    await waitFor(() => expect(listFetches).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(card()).toBeNull();

    // Nothing owed: it uploads as a new hearing.
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(mocks.uploadRecording.mock.calls[0][1].hearingId).toBeUndefined();
  });

  it("asks again for another file, and for a different matching reference", async () => {
    const user = userEvent.setup();
    hearings = [
      summary("h-1", "PA/01234/2026", [day(1, "2026-12-01")]),
      summary("h-2", "PA/05678/2026", [day(1, "2026-12-01")]),
    ];
    const { unmount } = render(<AddRecordingPage />);
    const field = await chooseFileWithReference(
      "PA/01234/2026",
      audio("recording.mp3")
    );
    await findCard();
    await user.click(
      screen.getByRole("radio", { name: /It’s a different hearing/ })
    );

    // A different matching reference: asked again, nothing chosen.
    fireEvent.change(field, { target: { value: "PA/05678/2026" } });
    const again = await screen.findByRole("group", {
      name: "This looks like PA/05678/2026",
    });
    expect(
      within(again)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).checked)
    ).toEqual([false, false]);
    unmount();

    // A different file with the first reference: asked again.
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026", audio("another.mp3"));
    expect(await findCard()).toBeDefined();
  });

  it("works without storage: it just asks again", async () => {
    const user = userEvent.setup();
    const set = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    const get = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    try {
      render(<AddRecordingPage />);
      await chooseFileWithReference("PA/01234/2026");
      await findCard();
      await user.click(
        screen.getByRole("radio", { name: /It’s a different hearing/ })
      );
      await user.click(submit());
      await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    } finally {
      set.mockRestore();
      get.mockRestore();
    }
  });

  it("drops a choice to add when the reference is edited so the hearing no longer matches", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    const field = await chooseFileWithReference("PA/01234/2026");
    await findCard();
    await user.click(screen.getByRole("radio", { name: /Add as day 3/ }));

    fireEvent.change(field, { target: { value: "PA/09999/2026" } });
    await waitFor(() => expect(card()).toBeNull());
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(mocks.uploadRecording.mock.calls[0][1].hearingId).toBeUndefined();
  });

  it("does not send an old choice when sent within 300 ms of an edit that now matches a hearing", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    const field = await chooseFileWithReference("PA/55555/2026");
    await waitFor(() => expect(listFetches).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 400));

    // Typed and sent before the card has settled: a choice is still owed.
    fireEvent.change(field, { target: { value: "PA/01234/2026" } });
    await user.click(submit());
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeDefined();
  });
});

// ─── where it is not offered ─────────────────────────────────────────────────

describe("Smart match card: where it is not offered", () => {
  it("is not offered when a hearing is already chosen (adding a day to a hearing)", async () => {
    // The target is read with its own call; the page for a hearing has no card.
    (fetch as ReturnType<typeof vi.fn>).mockImplementation(
      async (url: string) => {
        if (/\/api\/hearings\/[^/?]+\?/.test(url)) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              hearing: {
                id: "h-1",
                caseReference: "PA/01234/2026",
                days: [{ id: "d1" }],
              },
            }),
          };
        }
        if (/\/api\/hearings(\?|$)/.test(url)) {
          listFetches += 1;
          return { ok: true, status: 200, json: async () => ({ hearings }) };
        }
        return { ok: false, status: 500, json: async () => ({}) };
      }
    );
    render(<AddRecordingPage hearingId="h-1" />);
    await screen.findByText("Add a recording");
    await waitFor(() => screen.getByLabelText("Audio file input"));
    drop(audio("recording.mp3"));
    await screen.findByLabelText("Case reference");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(card()).toBeNull();
    expect(listFetches).toBe(0);
  });

  it("does not offer a hearing the list does not hold (other users and jurisdictions are not in it)", async () => {
    hearings = [summary("elsewhere", "PA/77777/2026", [day(1, "2026-12-01")])];
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await waitFor(() => expect(listFetches).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(card()).toBeNull();
  });

  it("uploads as a new hearing when the list could not be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    (fetch as ReturnType<typeof vi.fn>).mockImplementation(async () => ({
      ok: false,
      status: 500,
      json: async () => ({}),
    }));
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(card()).toBeNull();
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(mocks.uploadRecording.mock.calls[0][1].hearingId).toBeUndefined();
  });
});

// ─── keyboard ─────────────────────────────────────────────────────────────────

describe("Smart match card: keyboard", () => {
  it("moves between the radios with the arrow keys and chooses with Space", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    const group = await findCard();
    const [add, different] = within(group).getAllByRole("radio");

    // Tab from the reference field: date, then the group.
    (reference() as HTMLInputElement).focus();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(add);

    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(different);
    expect((different as HTMLInputElement).checked).toBe(true);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(add);

    // Space chooses the focused one.
    (different as HTMLInputElement).checked = false;
    add.focus();
    await user.keyboard(" ");
    expect((add as HTMLInputElement).checked).toBe(true);
  });

  it("has a visible name for each radio and a legend for the group", async () => {
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    const group = await findCard();
    expect(group.tagName).toBe("FIELDSET");
    expect(group.querySelector("legend")?.textContent).toBe(
      "This looks like PA/01234/2026"
    );
    for (const radio of within(group).getAllByRole("radio")) {
      expect(radio.closest("label")?.textContent?.length).toBeGreaterThan(10);
    }
  });
});

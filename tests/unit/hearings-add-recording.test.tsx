import { readFileSync } from "node:fs";
import { join } from "node:path";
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
import {
  expectAccessibleNames,
  expectNoDuplicateIds,
  expectOneH1,
} from "../a11y/structure";

// DIAAT-560b: Add a recording. The upload's own rules (what is refused, the
// upload reference, the follow-up after a lost answer) are the live
// component's and have their tests (tests/recording/unit/components); here the
// page around it: where it goes, what it asks, where it lands, who sees it.

// ─── mocks ────────────────────────────────────────────────────────────────────

let flags = new Set<string>(["redesign_hearings", "redesign_add_recording"]);
// `flagsRead`: the first read of the flags has finished (also after a failed one). `flagsLoaded`:
// a read has succeeded (`redesignManageLoaded`, which a failed read never sets).
let flagsRead = true;
let flagsLoaded = true;
let multiDay = false;
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: (name: string) => flags.has(name),
  useRuntimeFlags: () => ({ redesignManageLoaded: flagsLoaded }),
  useFlagsRead: () => flagsRead,
  useMultiDayHearings: () => multiDay,
  useMaxRecordingSeconds: () => 4 * 3600,
  useRecordingLimitSeconds: () => 4 * 3600,
  // The link helper reads it (hearing_workspace, DIAAT-547 workspace-23): off here, as in the live app.
  useHearingWorkspace: () => flags.has("hearing_workspace"),
}));

let permissions = new Set<string>(["recording.own"]);
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: (p: string) => permissions.has(p) }),
}));

let hasHearingRecordings = true;
let columnTitle = "Title";
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: { name: "Immigration and Asylum Chamber" },
    hasHearingRecordings,
    wording: (key: string) =>
      key === "records.column_title" ? columnTitle : key,
  }),
}));

const push = vi.fn();
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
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
  track: vi.fn(),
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

import { AddRecordingGate } from "@/components/hearings/add-recording/add-recording-gate";
import {
  AddRecordingPage,
  AddRecordingRoute,
} from "@/components/hearings/add-recording/add-recording-page";
import { addRecordingHref } from "@/lib/hearings/routes";
import {
  JurisdictionSwitchError,
  prepareForJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import type { TranscriptionJob } from "@/lib/recording/types";
import { NO_ANSWER } from "@/lib/recording/upload-failure";
import { RecordingUploadError } from "@/lib/recording/upload-recording";
import { toastStore } from "@/lib/toast";

// ─── fixtures ─────────────────────────────────────────────────────────────────

const HEARING_ID = "11111111-1111-4111-8111-111111111111";
const JOB = {
  id: "job-1",
  hearingId: "hearing-9",
  audioFileName: "day2.mp3",
} as TranscriptionJob;

const audio = (name = "day2.mp3") =>
  new File(["bytes"], name, { type: "audio/mpeg" });
const recorded = () =>
  new File(
    ["bytes"],
    "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
    { type: "video/mp4" }
  );
const input = () => screen.getByLabelText("Audio file input");
const drop = (...files: File[]) =>
  fireEvent.change(input(), { target: { files } });
const submit = () =>
  screen.getByRole("button", { name: "Upload and transcribe" });

let hearingResponse: { status: number; body?: unknown } | "network";
let uploadFetches: string[];

beforeEach(() => {
  flags = new Set(["redesign_hearings", "redesign_add_recording"]);
  flagsRead = true;
  flagsLoaded = true;
  multiDay = false;
  permissions = new Set(["recording.own"]);
  hasHearingRecordings = true;
  columnTitle = "Title";
  query = "";
  push.mockReset();
  toastStore.reset();
  document.title = "Add a recording – BenchNotes";
  mocks.uploadRecording.mockReset().mockResolvedValue(JOB);
  mocks.findUploadedJob
    .mockReset()
    .mockImplementation(async (_reference: string, signal?: AbortSignal) => {
      if (signal?.aborted) throw signal.reason;
      return null;
    });
  mocks.readAudioDurationSeconds.mockReset().mockResolvedValue(undefined);
  hearingResponse = {
    status: 200,
    body: {
      hearing: {
        id: HEARING_ID,
        caseReference: "PA/00001/2026",
        days: [{ id: "d1" }, { id: "d2" }],
      },
    },
  };
  uploadFetches = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/upload")) {
        // GET reads the size limit (not known here); a POST is a send.
        if (init?.method === "POST") uploadFetches.push(url);
        return { ok: false, json: async () => ({}) };
      }
      if (url.includes("/api/hearings/")) {
        const answer = hearingResponse;
        if (answer === "network") throw new Error("offline");
        return {
          ok: answer.status < 400,
          status: answer.status,
          json: async () => answer.body ?? {},
        };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ─── the page ─────────────────────────────────────────────────────────────────

describe("Add a recording: the page", () => {
  it("has one h1, a breadcrumb to Hearings, the intro and the drop area, and a sound structure", () => {
    const { container } = render(<AddRecordingPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Add a recording" })
    ).toBeDefined();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    const link = within(crumbs).getByRole("link", { name: "Hearings" });
    expect(link.getAttribute("href")).toBe("/hearings");
    expect(
      screen.getByText(
        "We’ll transcribe it, work out who’s speaking and add it to the hearing."
      )
    ).toBeDefined();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Drop an audio file here, or choose one",
      })
    ).toBeDefined();
    expectOneH1(container);
    expectNoDuplicateIds(container);
    expectAccessibleNames(container);
    // Nothing to send, so no way to send it yet.
    expect(
      screen.queryByRole("button", { name: "Upload and transcribe" })
    ).toBeNull();
  });

  it("reads the hearing to add to from the address, and a new hearing from none", () => {
    render(<AddRecordingRoute />);
    expect(
      screen.getByRole("link", { name: "Hearings" }).getAttribute("href")
    ).toBe("/hearings");
    expect(addRecordingHref(HEARING_ID)).toBe(
      `/hearings/add-recording?hearing=${HEARING_ID}`
    );
  });

  it("calls the reference what the jurisdiction calls it", async () => {
    columnTitle = "Appeal number";
    render(<AddRecordingPage />);

    drop(audio());

    expect(await screen.findByLabelText("Appeal number")).toBeDefined();
  });

  it("asks for the date of the hearing only when hearings can have days added", async () => {
    render(<AddRecordingPage />);
    drop(audio());
    await screen.findByLabelText("Case reference");
    expect(screen.queryByLabelText("Date of the hearing")).toBeNull();
  });

  it("asks for it, from the file when it says, when they can", async () => {
    multiDay = true;
    render(<AddRecordingPage />);

    drop(recorded());

    expect(
      (
        (await screen.findByLabelText(
          "Date of the hearing"
        )) as HTMLInputElement
      ).value
    ).toBe("2026-12-01");
    expect(
      screen.getByText("Taken from the file: 1 December 2026")
    ).toBeDefined();
  });

  it("prefills the reference from a recorder's file name, editable, and sends what is typed", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);

    drop(recorded());
    const field = (await screen.findByLabelText(
      "Case reference"
    )) as HTMLInputElement;
    expect(field.value).toBe("1234567/2024");
    await user.clear(field);
    await user.type(field, "PA/55555/2026");
    await user.click(submit());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    const [, details] = mocks.uploadRecording.mock.calls[0];
    expect(details.caseReference).toBe("PA/55555/2026");
    expect(details.hearingId).toBeUndefined();
  });

  it("Cancel goes back to Hearings", async () => {
    render(<AddRecordingPage />);
    drop(audio());

    const cancel = await screen.findByRole("link", { name: "Cancel" });
    expect(cancel.getAttribute("href")).toBe("/hearings");
  });
});

describe("Add a recording: refusals", () => {
  it("every refusal is the live message, before any byte is sent", async () => {
    render(<AddRecordingPage />);

    drop(new File(["x"], "notes.txt", { type: "text/plain" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "This file can't be uploaded"
    );

    drop(new File([], "empty.mp3", { type: "audio/mpeg" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("empty")
    );

    drop(audio("one.mp3"), audio("two.mp3"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Upload one recording at a time"
      )
    );

    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    expect(uploadFetches).toEqual([]);
  });

  it("a recording over the longest the API allows is refused with its length", async () => {
    mocks.readAudioDurationSeconds.mockResolvedValue(7 * 3600);
    render(<AddRecordingPage />);

    drop(audio("long.mp3"));

    const message = await screen.findByRole("alert");
    expect(message.textContent).toContain("4 hours");
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
  });

  it("shows the error summary when the reference is empty, with the title and a link", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    drop(audio());
    await user.clear(await screen.findByLabelText("Case reference"));

    await user.click(submit());

    const summary = await screen.findByRole("alert");
    expect(document.activeElement).toBe(summary);
    await user.click(
      within(summary).getByRole("link", { name: "Enter the case reference" })
    );
    expect(document.activeElement).toBe(
      screen.getByLabelText("Case reference")
    );
    expect(document.title).toBe("Error: Add a recording – BenchNotes");
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
  });

  it("the summary uses the jurisdiction's word for the reference", async () => {
    columnTitle = "Appeal number";
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    drop(audio());
    await user.clear(await screen.findByLabelText("Appeal number"));

    await user.click(submit());

    expect(
      within(await screen.findByRole("alert")).getByRole("link").textContent
    ).toBe("Enter the appeal number");
  });
});

// ─── where it lands ───────────────────────────────────────────────────────────

describe("Add a recording: after the upload", () => {
  it("lands on the hearing, not a table, and says so in a toast with the file name", async () => {
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/recording/jobs/hearing-9")
    );
    const messages = toastStore.getSnapshot().map((each) => each.message);
    expect(messages).toContain(
      `"${recorded().name}" submitted for transcription`
    );
  });

  it("lands on the hearing's workspace with hearing_workspace on, with no hop through the old page", async () => {
    flags = new Set([
      "redesign_hearings",
      "redesign_add_recording",
      "hearing_workspace",
    ]);
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/hearing/hearing-9/transcript")
    );
  });

  it("lands on the recording's own page when the API gave no hearing", async () => {
    mocks.uploadRecording.mockResolvedValue({ id: "job-7" });
    const user = userEvent.setup();
    render(<AddRecordingPage />);
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/recording/jobs/job-7")
    );
  });

  it("a lost answer: checks, then says the recording was added after all and lands on it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.uploadRecording.mockRejectedValue(
      new RecordingUploadError(NO_ANSWER)
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AddRecordingPage />);
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());

    expect(
      await screen.findByText("We couldn't finish uploading this recording")
    ).toBeDefined();
    expect(
      screen.getByText(/Checking whether your recording arrived/)
    ).toBeDefined();
    // No Dismiss while it checks, and the details are held.
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
    expect(screen.getByLabelText("Case reference")).toHaveProperty(
      "disabled",
      true
    );

    mocks.findUploadedJob.mockResolvedValue({
      ...JOB,
      audioFileName: recorded().name,
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(
      await screen.findByText("Your recording was added after all")
    ).toBeDefined();
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/recording/jobs/hearing-9")
    );
  });

  it("a lost answer that never arrived says so and Try again keeps the upload reference", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.uploadRecording.mockRejectedValue(
      new RecordingUploadError(NO_ANSWER)
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<AddRecordingPage />);
    drop(recorded());
    await screen.findByLabelText("Case reference");
    await user.click(submit());
    await screen.findByText("We couldn't finish uploading this recording");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(180_000);
    });

    expect(
      await screen.findByText("The recording has not been added")
    ).toBeDefined();
    const first = mocks.uploadRecording.mock.calls[0][1].reference;
    mocks.uploadRecording.mockResolvedValue(JOB);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(2));
    expect(mocks.uploadRecording.mock.calls[1][1].reference).toBe(first);
  });
});

// ─── a further day of a hearing ───────────────────────────────────────────────

describe("Add a recording to a hearing", () => {
  const renderForHearing = () =>
    render(<AddRecordingPage hearingId={HEARING_ID} />);

  it("names the hearing in the breadcrumb and prefills its reference", async () => {
    renderForHearing();

    const link = await screen.findByRole("link", { name: "PA/00001/2026" });
    expect(link.getAttribute("href")).toBe(`/recording/jobs/${HEARING_ID}`);
    drop(recorded());
    expect(
      ((await screen.findByLabelText("Case reference")) as HTMLInputElement)
        .value
    ).toBe("PA/00001/2026");
    expect(
      screen.getByRole("link", { name: "Cancel" }).getAttribute("href")
    ).toBe(`/recording/jobs/${HEARING_ID}`);
  });

  it("links back to the hearing's workspace, not its old page, with hearing_workspace on", async () => {
    flags = new Set([
      "redesign_hearings",
      "redesign_add_recording",
      "hearing_workspace",
    ]);
    renderForHearing();
    const link = await screen.findByRole("link", { name: "PA/00001/2026" });
    expect(link.getAttribute("href")).toBe(`/hearing/${HEARING_ID}/transcript`);
    drop(recorded());
    await screen.findByLabelText("Case reference");
    expect(
      screen.getByRole("link", { name: "Cancel" }).getAttribute("href")
    ).toBe(`/hearing/${HEARING_ID}/transcript`);
  });

  it("asks for the hearing in the tab's own jurisdiction, without its transcripts", async () => {
    renderForHearing();
    await screen.findByRole("link", { name: "PA/00001/2026" });

    const [url] = (
      fetch as unknown as { mock: { calls: string[][] } }
    ).mock.calls.find(([each]) => each.includes("/api/hearings/")) ?? [""];
    expect(url).toContain(`/api/hearings/${HEARING_ID}?transcripts=false`);
  });

  it("accepts a hearing that exists with no recording day yet, as a New hearing's Upload leaves it", async () => {
    // The API answers 200 with `days: []` for a hearing made before its recording.
    hearingResponse = {
      status: 200,
      body: {
        hearing: { id: HEARING_ID, caseReference: "PA/00001/2026", days: [] },
      },
    };
    renderForHearing();

    const link = await screen.findByRole("link", { name: "PA/00001/2026" });
    expect(link.getAttribute("href")).toBe(`/recording/jobs/${HEARING_ID}`);
    expect(screen.queryByText("We can’t find that hearing")).toBeNull();
    expect(input()).toBeDefined();
  });

  it("a New hearing made for an upload (?hearing=<id>, no day) takes the recording and sends it to that hearing", async () => {
    const user = userEvent.setup();
    hearingResponse = {
      status: 200,
      body: {
        hearing: { id: HEARING_ID, caseReference: "AB/1", days: [] },
      },
    };
    query = `hearing=${HEARING_ID}`;
    render(<AddRecordingRoute />);
    await screen.findByRole("link", { name: "AB/1" });
    drop(audio());
    expect(
      ((await screen.findByLabelText("Case reference")) as HTMLInputElement)
        .value
    ).toBe("AB/1");

    await user.click(submit());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    const [, details] = mocks.uploadRecording.mock.calls[0];
    expect(details.hearingId).toBe(HEARING_ID);
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("a response with no hearing in it is still not a hearing", async () => {
    hearingResponse = { status: 200, body: {} };
    renderForHearing();

    expect(await screen.findByText("We can’t find that hearing")).toBeDefined();
    expect(screen.queryByLabelText("Audio file input")).toBeNull();
  });

  it("changing the reference says the hearing is not renamed, and the upload goes to the hearing without it", async () => {
    const user = userEvent.setup();
    renderForHearing();
    await screen.findByRole("link", { name: "PA/00001/2026" });
    drop(audio());
    const field = (await screen.findByLabelText(
      "Case reference"
    )) as HTMLInputElement;

    await user.clear(field);
    await user.type(field, "PA/99999/2026");
    expect(
      screen.getByText(
        "This recording will be added to PA/00001/2026. Changing this does not rename that hearing."
      )
    ).toBeDefined();
    await user.click(submit());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    const [, details] = mocks.uploadRecording.mock.calls[0];
    expect(details.hearingId).toBe(HEARING_ID);
    expect(details.caseReference).toBeUndefined();
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("a hearing that is not there is said so, with a way back, and nothing to upload to", async () => {
    hearingResponse = { status: 404 };
    renderForHearing();

    expect(await screen.findByText("We can’t find that hearing")).toBeDefined();
    expect(
      screen.getByRole("link", { name: "Back to Hearings" })
    ).toBeDefined();
    expect(screen.queryByLabelText("Audio file input")).toBeNull();
  });

  it("a hearing that could not be loaded can be tried again", async () => {
    const user = userEvent.setup();
    hearingResponse = "network";
    renderForHearing();
    await screen.findByText("We couldn’t load that hearing");

    hearingResponse = {
      status: 200,
      body: {
        hearing: { id: HEARING_ID, caseReference: "PA/00001/2026", days: [{}] },
      },
    };
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("link", { name: "PA/00001/2026" })
    ).toBeDefined();
  });
});

// ─── guards ───────────────────────────────────────────────────────────────────

describe("Add a recording: switching jurisdiction", () => {
  it("is refused while a recording is uploading, and allowed again once it has", async () => {
    const user = userEvent.setup();
    let finish: (job: TranscriptionJob) => void = () => undefined;
    mocks.uploadRecording.mockReturnValue(
      new Promise<TranscriptionJob>((resolve) => {
        finish = resolve;
      })
    );
    render(<AddRecordingPage />);
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    drop(recorded());
    await screen.findByLabelText("Case reference");

    await user.click(submit());
    await screen.findByRole("button", { name: "Uploading…" });

    await expect(prepareForJurisdictionSwitch()).rejects.toBeInstanceOf(
      JurisdictionSwitchError
    );
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    await act(async () => finish(JOB));
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("asks before the person leaves while it uploads", async () => {
    const user = userEvent.setup();
    mocks.uploadRecording.mockReturnValue(new Promise(() => undefined));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<AddRecordingPage />);
    drop(recorded());
    await screen.findByLabelText("Case reference");
    await user.click(submit());
    await screen.findByRole("button", { name: "Uploading…" });

    await user.click(screen.getByRole("link", { name: "Hearings" }));

    expect(confirm).toHaveBeenCalledWith(
      "Your recording is still uploading. If you leave this page now, it may not be added. Leave anyway?"
    );
    confirm.mockRestore();
  });
});

// ─── who sees it ──────────────────────────────────────────────────────────────

describe("Add a recording: the gate", () => {
  const page = () => (
    <AddRecordingGate>
      <p>the page</p>
    </AddRecordingGate>
  );

  it("shows the page with the flag on, to someone who records hearings", () => {
    render(page());
    expect(screen.getByText("the page")).toBeDefined();
  });

  it("is not a page with the flag off", () => {
    flags = new Set(["redesign_hearings"]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(page())).toThrow("NEXT_NOT_FOUND");
  });

  it("waits for the flags to be read rather than flash a not-found page", () => {
    flags = new Set();
    flagsRead = false;
    flagsLoaded = false;
    render(page());
    expect(screen.queryByText("the page")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("is not a page when the first read of the flags failed, rather than a skeleton for good", () => {
    // A failed GET /api/flags: the read has finished (`flagsRead`), nothing was loaded, and the
    // deploy default (off) stands.
    flags = new Set();
    flagsRead = true;
    flagsLoaded = false;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(page())).toThrow("NEXT_NOT_FOUND");
  });

  it("still shows the page after a failed read when the deploy default has the flag on", () => {
    flagsRead = true;
    flagsLoaded = false;
    render(page());
    expect(screen.getByText("the page")).toBeDefined();
  });

  it("does not show a dictation-only person the page, though the Hearings area admits them", () => {
    permissions = new Set(["dictation.use"]);
    render(page());
    expect(screen.queryByText("the page")).toBeNull();
  });

  it("does not show it in a jurisdiction that does not record hearings", () => {
    hasHearingRecordings = false;
    render(page());
    expect(screen.queryByText("the page")).toBeNull();
  });
});

describe("Add a recording: the route files", () => {
  const read = (path: string) =>
    readFileSync(join(process.cwd(), path), "utf8");

  it("has a title of its own and is wrapped in the gate", () => {
    const source = read("app/hearings/add-recording/page.tsx");
    expect(source).toContain('title: "Add a recording"');
    expect(source).toContain("AddRecordingGate");
  });

  it("is in the page list and the accessibility route list", () => {
    expect(read("lib/page-routes.ts")).toContain('"/hearings/add-recording"');
    expect(read("tests/a11y/routes.ts")).toContain(
      'route: "/hearings/add-recording"'
    );
  });
});

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";

// hearings-15 (DIAAT-554, 560c, D5): the smart match card fed by the backend's suggestions
// (`POST /api/hearing-records/matches`). A hearing with a dictation and no recording is offered as
// "Add this recording to {reference}"; 403 and 404 fall back to the client-side comparison;
// nothing is acted on without a click; adding the recording is one upload that names the hearing.

// user-event's arrow-key walk through a radio group asks for `CSS.escape`, which jsdom lacks.
if (typeof CSS === "undefined") {
  (globalThis as { CSS?: unknown }).CSS = {};
}
if (!CSS.escape) {
  CSS.escape = (value: string) => value.replace(/[^\w-]/g, "\\$&");
}

// ─── mocks ────────────────────────────────────────────────────────────────────

let multiDay = true;
let hearingRecordsOn = true;
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: (name: string) =>
    name === "hearing_records" ? hearingRecordsOn : true,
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

const suggestion = (
  id: string,
  caseReference: string,
  over: Record<string, unknown> = {}
) => ({
  hearing_id: id,
  case_reference: caseReference,
  day_count: 2,
  day_dates: ["2026-12-01", "2026-12-02"],
  recording_state: "completed",
  has_dictation: false,
  created_at: "2026-12-02T10:00:00Z",
  ...over,
});

const dictationOnly = (id = "d-1", caseReference = "PA/01234/2026") =>
  suggestion(id, caseReference, {
    day_count: 0,
    day_dates: [],
    recording_state: "none",
    has_dictation: true,
  });

// What the endpoint answers: a list, or a refusal status.
let endpoint: { status: number; body: unknown };
let matchUrls: string[];
let matchRequests: {
  method: string;
  body: string | undefined;
  headers: unknown;
}[];
let otherCalls: { url: string; method: string }[];
// The client-side source (fallback).
let hearings: unknown[];
let listFetches: number;

const FILE_AT = 1_700_000_000_000;
const audio = (name = "recording.mp3") =>
  new File(["bytes"], name, { type: "audio/mpeg", lastModified: FILE_AT });
const drop = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText("Audio file input"), {
    target: { files },
  });
const submit = () =>
  screen.getByRole("button", { name: "Upload and transcribe" });

async function chooseFileWithReference(value: string, file: File = audio()) {
  drop(file);
  const field = (await screen.findByLabelText(
    "Case reference"
  )) as HTMLInputElement;
  fireEvent.change(field, { target: { value } });
  return field;
}

const card = () => screen.queryByRole("group", { name: /This looks like/ });
const findCard = () => screen.findByRole("group", { name: /This looks like/ });
// Calls that write (the page also reads its upload limits).
const writes = () => otherCalls.filter((c) => c.method !== "GET");
const settle = () => new Promise((resolve) => setTimeout(resolve, 450));

const day = (n: number, date: string) => ({
  jobId: `j${n}`,
  dayNumber: n,
  hearingDate: date,
  audioFileName: `d${n}.mp3`,
  status: "COMPLETED",
  progressPercent: 100,
  uploadedAt: "2026-12-01T10:00:00Z",
});
const localHearing = (id: string, caseReference: string, n: number) => ({
  id,
  caseReference,
  tribunal: "IAC",
  status: "COMPLETED",
  updatedAt: "2026-12-02T10:00:00Z",
  dayCount: n,
  daysComplete: n,
  daysFailed: 0,
  days: Array.from({ length: n }, (_, i) => day(i + 1, `2026-12-0${i + 1}`)),
});

beforeEach(() => {
  multiDay = true;
  hearingRecordsOn = true;
  sessionStorage.clear();
  toastStore.reset();
  document.title = "Add a recording – BenchNotes";
  endpoint = { status: 200, body: [suggestion("h-1", "PA/01234/2026")] };
  matchUrls = [];
  matchRequests = [];
  otherCalls = [];
  hearings = [localHearing("local-1", "PA/01234/2026", 3)];
  listFetches = 0;
  mocks.uploadRecording.mockReset().mockResolvedValue(JOB);
  mocks.findUploadedJob.mockReset().mockResolvedValue(null);
  mocks.readAudioDurationSeconds.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (/\/hearing-records\/matches/.test(url)) {
        matchUrls.push(url);
        matchRequests.push({
          method: init?.method ?? "GET",
          body: init?.body as string | undefined,
          headers: init?.headers,
        });
        return {
          ok: endpoint.status < 300,
          status: endpoint.status,
          headers: { get: () => null },
          json: async () => endpoint.body,
        };
      }
      if (/\/api\/hearings(\?|$)/.test(url)) {
        listFetches += 1;
        return { ok: true, status: 200, json: async () => ({ hearings }) };
      }
      otherCalls.push({ url, method: init?.method ?? "GET" });
      return { ok: false, status: 500, json: async () => ({}) };
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// ─── from the endpoint ────────────────────────────────────────────────────────

describe("Smart match from the endpoint", () => {
  it("renders the card from the endpoint's suggestions, and does not read the client-side list", async () => {
    const { container } = render(<AddRecordingPage />);
    await chooseFileWithReference("pa_01234_2026");

    const group = await findCard();
    expect(
      within(group).getByText("This looks like PA/01234/2026")
    ).toBeDefined();
    expect(
      within(group).getByRole("radio", {
        name: /Add as day 3 of PA\/01234\/2026/,
      })
    ).toBeDefined();
    expect(within(group).getByText("already has 2 days")).toBeDefined();
    expect(
      within(group)
        .getAllByRole("radio")
        .map((r) => (r as HTMLInputElement).checked)
    ).toEqual([false, false]);
    expect(listFetches).toBe(0);
    expectNoDuplicateIds(container);
    expectAccessibleNames(container);
  });

  it("asks once for the settled reference, with the reference in the POST body and not the URL", async () => {
    render(<AddRecordingPage />);
    const field = await chooseFileWithReference("PA/0");
    fireEvent.change(field, { target: { value: "PA/01" } });
    fireEvent.change(field, { target: { value: "PA/01234/2026" } });
    await findCard();
    expect(matchUrls).toHaveLength(1);
    expect(matchUrls[0]).toMatch(/\/hearing-records\/matches$/);
    expect(matchRequests[0].method).toBe("POST");
    expect(
      new Headers(matchRequests[0].headers as HeadersInit).get("Content-Type")
    ).toBe("application/octet-stream");
    expect(JSON.parse(matchRequests[0].body ?? "{}")).toEqual({
      case_reference: "PA/01234/2026",
    });
  });

  it("offers a hearing that has a dictation and no recording as 'Add this recording to {reference}'", async () => {
    endpoint = { status: 200, body: [dictationOnly()] };
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");

    const group = await findCard();
    expect(
      within(group).getByRole("radio", {
        name: /Add this recording to PA\/01234\/2026/,
      })
    ).toBeDefined();
    expect(
      within(group).getByText("Has a dictation and no recording yet")
    ).toBeDefined();
    expect(within(group).queryByText(/Add as day/)).toBeNull();
  });

  it("still offers a hearing with no recording yet when the multi-day flag is off, and nothing with days", async () => {
    multiDay = false;
    endpoint = {
      status: 200,
      body: [suggestion("h-1", "PA/01234/2026"), dictationOnly("d-1")],
    };
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");

    const group = await findCard();
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(within(group).getByText(/Add this recording to/)).toBeDefined();
    expect(within(group).queryByText(/Add as day/)).toBeNull();
    expect(listFetches).toBe(0);
  });

  it("shows nothing for an empty answer, and the upload goes as a new hearing", async () => {
    const user = userEvent.setup();
    endpoint = { status: 200, body: [] };
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/55555/2026");
    await waitFor(() => expect(matchUrls).toHaveLength(1));
    await settle();
    expect(card()).toBeNull();

    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalled());
    expect(mocks.uploadRecording.mock.calls[0][1].hearingId).toBeUndefined();
  });

  it("does not ask the endpoint for a hearing that is already the target", async () => {
    render(<AddRecordingPage hearingId="h-9" />);
    await settle();
    expect(matchUrls).toHaveLength(0);
  });
});

// ─── the fallback ─────────────────────────────────────────────────────────────

describe("Smart match fallback", () => {
  it.each([
    [404, "the endpoint is off"],
    [403, "the user may not use it"],
    [500, "the service failed"],
  ])("falls back to the client-side match on %i (%s)", async (status) => {
    endpoint = { status, body: { detail: "no" } };
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");

    const group = await findCard();
    // The client-side hearing (3 days), not the endpoint's.
    expect(
      within(group).getByRole("radio", { name: /Add as day 4 of PA/ })
    ).toBeDefined();
    expect(listFetches).toBeGreaterThan(0);
  });

  it("asks the endpoint only once after it failed, then matches client-side as the reference changes", async () => {
    endpoint = {
      status: 404,
      body: { detail: { code: "hearing_records_off" } },
    };
    render(<AddRecordingPage />);
    const field = await chooseFileWithReference("PA/01234/2026");
    await findCard();

    fireEvent.change(field, { target: { value: "PA/55555/2026" } });
    await waitFor(() => expect(card()).toBeNull());
    fireEvent.change(field, { target: { value: "PA/01234/2026" } });
    await findCard();
    expect(matchUrls).toHaveLength(1);
  });

  it("does not read the client-side list without the multi-day flag", async () => {
    multiDay = false;
    endpoint = { status: 404, body: {} };
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await waitFor(() => expect(matchUrls).toHaveLength(1));
    await settle();
    expect(card()).toBeNull();
    expect(listFetches).toBe(0);
  });
});

// ─── acting on a suggestion ───────────────────────────────────────────────────

describe("Smart match with hearing_records off", () => {
  it("makes no request to the endpoint, which would only answer 404, and matches client-side from the start", async () => {
    hearingRecordsOn = false;
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");

    const group = await findCard();
    expect(
      within(group).getByRole("radio", {
        name: /Add as day 4 of PA\/01234\/2026/,
      })
    ).toBeDefined();
    await settle();
    expect(matchUrls).toHaveLength(0);
    expect(listFetches).toBeGreaterThan(0);
  });

  it("makes no request at all without multi-day either, and shows no card", async () => {
    hearingRecordsOn = false;
    multiDay = false;
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await settle();
    expect(matchUrls).toHaveLength(0);
    expect(card()).toBeNull();
  });
});

describe("Smart match: nothing happens without a click", () => {
  it("makes no upload and no link while the card is shown and untouched, and refuses to send until a choice is made", async () => {
    const user = userEvent.setup();
    endpoint = { status: 200, body: [dictationOnly()] };
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await findCard();
    await settle();
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);

    await user.click(submit());
    expect(mocks.uploadRecording).not.toHaveBeenCalled();
    expect(
      screen.getAllByText(
        "Choose whether this is another day of PA/01234/2026 or a different hearing"
      ).length
    ).toBeGreaterThan(0);
    expect(writes()).toEqual([]);
  });

  it("adds the recording to the chosen hearing with one upload that names it, and no other write", async () => {
    const user = userEvent.setup();
    endpoint = { status: 200, body: [dictationOnly("d-1")] };
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026");
    await findCard();
    await user.click(
      screen.getByRole("radio", { name: /Add this recording to PA/ })
    );
    await user.click(submit());

    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(1));
    const [, details] = mocks.uploadRecording.mock.calls[0];
    expect(details.hearingId).toBe("d-1");
    expect(details.caseReference).toBeUndefined();
    // The upload is the confirm call (the API audits it); nothing else is written, and no link.
    expect(writes()).toEqual([]);
    expect(matchUrls).toHaveLength(1);
  });

  it("sends no hearing when the judge says it is a different hearing, and remembers it for the file", async () => {
    const user = userEvent.setup();
    const file = audio();
    render(<AddRecordingPage />);
    await chooseFileWithReference("PA/01234/2026", file);
    await findCard();
    await user.click(
      screen.getByRole("radio", { name: /It’s a different hearing/ })
    );
    expect(sessionStorage.getItem(declinedKey(file))).toBe("pa012342026");
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(1));
    expect(mocks.uploadRecording.mock.calls[0][1].hearingId).toBeUndefined();
  });

  it("lists several suggestions in the endpoint's order and the judge chooses", async () => {
    const user = userEvent.setup();
    endpoint = {
      status: 200,
      body: [
        suggestion("new", "pa 01234 2026", {
          day_count: 3,
          day_dates: ["2026-12-01", "2026-12-03", "2026-12-04"],
        }),
        dictationOnly("d-1"),
      ],
    };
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
      "Add this recording to PA/01234/2026"
    );

    await user.click(radios[0]);
    await user.click(submit());
    await waitFor(() => expect(mocks.uploadRecording).toHaveBeenCalledTimes(1));
    expect(mocks.uploadRecording.mock.calls[0][1].hearingId).toBe("new");
  });
});

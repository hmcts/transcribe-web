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
import { DayWithoutTranscript } from "@/components/recording/transcript/hearing-day-controls";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import { placesOf } from "@/lib/recording/hearing-days";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf, oneDayHearing } from "../hearing-fixtures";

// DIAAT-428: a hearing's page shows every day of it, each transcribed on its
// own. Adding, deleting and redating days are behind multi_day_hearings.

let multiDay = false;
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => multiDay,
}));

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/recording/audio-duration", () => ({
  readAudioDurationSeconds: vi.fn().mockResolvedValue(undefined),
}));

function job(
  id: string,
  overrides: Partial<TranscriptionJob> = {}
): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    segments: [
      {
        id: `${id}-s1`,
        speaker: "Judge",
        speakerColor: "#000000",
        text: `Said on ${id}.`,
        startTime: 3,
        duration: 5,
      },
    ],
    accuracy: {
      confidenceScore: 90,
      wordsTranscribed: 100,
      lowConfidenceCount: 0,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
    ...overrides,
  };
}

const TWO_DAYS = () => hearingOf([job("day-1"), job("day-2")]);

function ok(body: unknown, status = 200) {
  return { ok: true, status, json: () => Promise.resolve(body) };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  multiDay = false;
  fetchMock = vi.fn().mockResolvedValue(ok({}));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function daySection(n: number): HTMLElement {
  return screen.getByRole("region", { name: new RegExp(`^Day ${n},`) });
}

describe("a hearing of several days", () => {
  it("shows each day under a heading with its date, file and status", () => {
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1"),
          job("day-2", {
            status: "FAILED",
            segments: undefined,
            errorMessage: "Speech failed",
          }),
        ])}
      />
    );

    const first = daySection(1);
    expect(
      within(first).getByRole("heading", { name: "Day 1, 10 November 2026" })
    ).toBeDefined();
    expect(within(first).getByText("day-1.mp3")).toBeDefined();
    expect(within(first).getByText("Completed")).toBeDefined();
    expect(within(first).getByText("Said on day-1.")).toBeDefined();

    const second = daySection(2);
    expect(
      within(second).getByRole("heading", { name: "Day 2, 11 November 2026" })
    ).toBeDefined();
    expect(within(second).getByText("Failed")).toBeDefined();
    expect(within(second).getByText("Speech failed")).toBeDefined();
  });

  it("changes a segment through its own day's job", async () => {
    fetchMock.mockResolvedValue(ok({ job: job("day-2") }));
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);

    const day2 = daySection(2);
    await userEvent.click(
      within(day2).getByRole("button", { name: "Rename speaker Judge" })
    );
    const input = within(day2).getByLabelText("New name for Judge");
    await userEvent.clear(input);
    await userEvent.type(input, "Counsel");
    await userEvent.click(
      within(day2).getByRole("button", { name: "Replace one" })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/jobs/day-2/segments/day-2-s1/speaker"
    );
  });

  it("plays one day at a time: a segment of another day puts the player and the sidebar on that day", () => {
    const { container } = render(
      <HearingDetailView initialHearing={TWO_DAYS()} />
    );
    const audio = () => container.querySelector("audio") as HTMLAudioElement;
    expect(audio().getAttribute("src")).toBe("/api/audio/day-1");
    expect(screen.getByText("Day 1", { selector: "aside p" })).toBeDefined();

    fireEvent.click(
      within(daySection(2)).getByRole("button", { name: "0:03" })
    );

    expect(audio().getAttribute("src")).toBe("/api/audio/day-2");
    expect(screen.getByText("Day 2", { selector: "aside p" })).toBeDefined();
    // The seek waits for the day's audio to load.
    Object.defineProperty(audio(), "duration", {
      value: 60,
      configurable: true,
    });
    fireEvent(audio(), new Event("loadedmetadata"));
    expect(audio().currentTime).toBe(3);
  });

  it("says which day's audio cannot be played", () => {
    const { container } = render(
      <HearingDetailView initialHearing={TWO_DAYS()} />
    );
    fireEvent.click(
      within(daySection(2)).getByRole("button", { name: "Listen to this day" })
    );
    fireEvent(
      container.querySelector("audio") as HTMLAudioElement,
      new Event("error")
    );

    expect(
      screen.getByText("Audio playback is unavailable for day 2.")
    ).toBeDefined();
  });

  it("asks only for the days still in progress, on their own", async () => {
    vi.useFakeTimers();
    const hearing = hearingOf([
      job("day-1"),
      job("day-2", { status: "PROCESSING", segments: undefined }),
    ]);
    fetchMock.mockResolvedValue(ok({ job: job("day-2") }));
    render(<HearingDetailView initialHearing={hearing} />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/jobs/day-2",
    ]);
    vi.useRealTimers();
    expect(
      await within(daySection(2)).findByText("Said on day-2.")
    ).toBeDefined();
  });
});

describe("with multi_day_hearings off", () => {
  it("offers no way to add, delete or redate days", () => {
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);
    expect(screen.queryByText("Add audio to this hearing")).toBeNull();
    expect(screen.queryByRole("button", { name: /delete day/i })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /change the date/i })
    ).toBeNull();
  });

  it("shows a one-day hearing as a recording, with its date but no day heading and no way to change it", () => {
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);
    expect(screen.queryByRole("heading", { name: /^Day 1,/ })).toBeNull();
    expect(screen.getByText(/Date of the hearing/).textContent).toBe(
      "Date of the hearing: 10 November 2026"
    );
    expect(
      screen.queryByRole("button", { name: /change the date/i })
    ).toBeNull();
    expect(screen.getByText("Said on day-1.")).toBeDefined();
  });
});

describe("with multi_day_hearings on", () => {
  beforeEach(() => {
    multiDay = true;
  });

  it("adds a recording to the hearing through /api/upload, as a new day in its place", async () => {
    fetchMock.mockResolvedValue(
      ok(
        {
          job: job("day-3", {
            status: "PENDING",
            segments: undefined,
            hearingId: "day-1",
            hearingDate: "2026-11-10",
            uploadedAt: "2026-11-12T09:00:00Z",
          }),
        },
        201
      )
    );
    const user = userEvent.setup();
    const placed = TWO_DAYS();
    const places = placesOf(placed.days);
    render(
      <HearingDetailView
        initialHearing={{
          ...placed,
          days: placed.days.map((day, i) => ({ ...day, ...places[i] })),
        }}
      />
    );

    const panel = screen.getByRole("region", {
      name: "Add audio to this hearing",
    });
    await user.upload(
      within(panel).getByLabelText("Audio file input"),
      new File(["bytes"], "day3.mp3", { type: "audio/mpeg" })
    );
    fireEvent.change(within(panel).getByLabelText("Date of the hearing"), {
      target: { value: "2026-11-10" },
    });
    await user.click(
      within(panel).getByRole("button", { name: "Add to this hearing" })
    );

    const added = () =>
      screen.getByRole("region", {
        name: /^Day 1, 10 November 2026, Recording 2 of 2/,
      });
    await waitFor(() => expect(added()).toBeDefined());
    const [url, init] = fetchMock.mock.calls.find(
      ([, i]) => i?.method === "POST"
    ) as [string, RequestInit];
    expect(url).toBe("/api/upload");
    expect(init.headers).toMatchObject({
      "X-Hearing-Id": "day-1",
      "X-Hearing-Date": "2026-11-10",
    });
    // Same date as day 1, uploaded after it: day 1's second recording.
    expect(within(added()).getByText("day-3.mp3")).toBeDefined();
    expect(
      screen.getByRole("region", {
        name: /^Day 1, 10 November 2026, Recording 1 of 2/,
      })
    ).toBeDefined();
    expect(within(daySection(2)).getByText("day-2.mp3")).toBeDefined();
  });

  it("turns a one-day hearing into one of two days when a recording is added", async () => {
    fetchMock.mockResolvedValue(
      ok(
        {
          job: job("day-2", {
            status: "PENDING",
            segments: undefined,
            hearingId: "day-1",
            hearingDate: "2026-11-11",
          }),
        },
        201
      )
    );
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    const panel = screen.getByRole("region", {
      name: "Add audio to this hearing",
    });
    await user.upload(
      within(panel).getByLabelText("Audio file input"),
      new File(["bytes"], "day2.mp3", { type: "audio/mpeg" })
    );
    await user.click(
      within(panel).getByRole("button", { name: "Add to this hearing" })
    );

    expect(
      await screen.findByRole("heading", { name: /^Day 2,/ })
    ).toBeDefined();
    expect(screen.getByRole("heading", { name: /^Day 1,/ })).toBeDefined();
  });

  it("offers adding audio while the only day is still being transcribed", () => {
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(
          job("day-1", { status: "PROCESSING", segments: undefined })
        )}
      />
    );
    expect(screen.getByText(/still in progress/i)).toBeDefined();
    expect(
      screen.getByRole("region", { name: "Add audio to this hearing" })
    ).toBeDefined();
  });

  it("deletes one day, keeping the others, and numbers them again", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 204,
      json: () => Promise.reject(),
    });
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1"), job("day-2"), job("day-3")])}
      />
    );

    await user.click(screen.getByRole("button", { name: "Delete day 1" }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    await waitFor(() =>
      expect(screen.queryByRole("region", { name: /^Day 3,/ })).toBeNull()
    );
    const deleted = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "DELETE"
    );
    expect(deleted?.[0]).toBe("/api/jobs/day-1");
    expect(within(daySection(1)).getByText("day-2.mp3")).toBeDefined();
    expect(screen.queryByText("Said on day-1.")).toBeNull();
  });

  it("keeps the day, and says so, when it cannot be deleted", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: () =>
        Promise.resolve({
          error: "This recording cannot be deleted at the moment.",
        }),
    });
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);

    await user.click(screen.getByRole("button", { name: "Delete day 2" }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    expect(
      await screen.findByText("This recording cannot be deleted at the moment.")
    ).toBeDefined();
    expect(screen.getByText("Said on day-2.")).toBeDefined();
  });

  it("does not offer to delete the only day of a hearing", () => {
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);
    expect(screen.queryByRole("button", { name: /delete day/i })).toBeNull();
  });

  it("changes a day's date and puts the days in the new order", async () => {
    fetchMock.mockResolvedValue(
      ok({
        hearing: {
          id: "day-1",
          caseReference: "PA/00001/2026",
          tribunal: "First-tier Tribunal",
          status: "completed",
          dayCount: 2,
          daysComplete: 2,
          daysFailed: 0,
          days: [
            { jobId: "day-2", dayNumber: 1, hearingDate: "2026-11-11" },
            { jobId: "day-1", dayNumber: 2, hearingDate: "2026-11-12" },
          ],
        },
      })
    );
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);

    await user.click(
      screen.getByRole("button", { name: "Change date of day 1" })
    );
    const input = within(daySection(1)).getByDisplayValue("2026-11-10");
    fireEvent.change(input, { target: { value: "2026-11-12" } });
    await user.click(
      within(daySection(1)).getByRole("button", { name: "Save" })
    );

    await waitFor(() =>
      expect(within(daySection(2)).getByText("day-1.mp3")).toBeDefined()
    );
    expect(
      within(daySection(2)).getByRole("heading", {
        name: "Day 2, 12 November 2026",
      })
    ).toBeDefined();
    const [url, init] = fetchMock.mock.calls.find(
      ([, i]) => i?.method === "PATCH"
    ) as [string, RequestInit & { body: string }];
    expect(url).toBe("/api/jobs/day-1/hearing-date");
    expect(JSON.parse(init.body)).toEqual({ hearingDate: "2026-11-12" });
  });

  it("shows and changes the date of a one-day hearing", async () => {
    fetchMock.mockResolvedValue(
      ok({
        hearing: {
          id: "day-1",
          status: "completed",
          days: [{ jobId: "day-1", dayNumber: 1, hearingDate: "2026-11-01" }],
        },
      })
    );
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    expect(screen.getByText("10 November 2026")).toBeDefined();
    await user.click(
      screen.getByRole("button", { name: "Change date of day 1" })
    );
    fireEvent.change(screen.getByDisplayValue("2026-11-10"), {
      target: { value: "2026-11-01" },
    });
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("1 November 2026")).toBeDefined();
  });

  it("says why a date was not changed", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: () =>
        Promise.resolve({ error: "The date cannot be changed at the moment." }),
    });
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={TWO_DAYS()} />);

    await user.click(
      screen.getByRole("button", { name: "Change date of day 2" })
    );
    await user.click(
      within(daySection(2)).getByRole("button", { name: "Save" })
    );

    expect(
      await within(daySection(2)).findByText(
        "The date cannot be changed at the moment."
      )
    ).toBeDefined();
  });

  const STILL_BEING_TRANSCRIBED = () =>
    oneDayHearing(job("day-1", { status: "PROCESSING", segments: undefined }));
  const caseReference = () =>
    screen.getByLabelText("Case reference") as HTMLInputElement;
  const typeCaseReference = async (
    user: ReturnType<typeof userEvent.setup>
  ) => {
    await user.click(
      screen.getByRole("button", { name: "Change case reference" })
    );
    await user.clear(caseReference());
    await user.type(caseReference(), "PA/99999/2026");
  };

  it("keeps a date and a case reference being changed when the only recording's transcript arrives", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={STILL_BEING_TRANSCRIBED()} />);
    await typeCaseReference(user);
    await user.click(
      screen.getByRole("button", { name: "Change date of day 1" })
    );
    fireEvent.change(screen.getByDisplayValue("2026-11-10"), {
      target: { value: "2026-11-01" },
    });
    fetchMock.mockResolvedValue(ok({ job: job("day-1") }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expect(screen.getByDisplayValue("2026-11-01")).toBeDefined();
    expect(caseReference().value).toBe("PA/99999/2026");
  });

  it("keeps a case reference being changed when a recording is added while the only one is still being transcribed", async () => {
    fetchMock.mockResolvedValue(
      ok(
        {
          job: job("day-2", {
            status: "PENDING",
            segments: undefined,
            hearingId: "day-1",
            hearingDate: "2026-11-11",
          }),
        },
        201
      )
    );
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={STILL_BEING_TRANSCRIBED()} />);
    await typeCaseReference(user);

    const panel = screen.getByRole("region", {
      name: "Add audio to this hearing",
    });
    await user.upload(
      within(panel).getByLabelText("Audio file input"),
      new File(["bytes"], "day2.mp3", { type: "audio/mpeg" })
    );
    await user.click(
      within(panel).getByRole("button", { name: "Add to this hearing" })
    );

    expect(
      await screen.findByRole("heading", { name: /^Day 2,/ })
    ).toBeDefined();
    expect(caseReference().value).toBe("PA/99999/2026");
  });

  const addAudioPanel = () =>
    screen.getByRole("region", { name: "Add audio to this hearing" });
  const chooseRecordingToAdd = async (
    user: ReturnType<typeof userEvent.setup>
  ) => {
    await user.upload(
      within(addAudioPanel()).getByLabelText("Audio file input"),
      new File(["bytes"], "day3.mp3", { type: "audio/mpeg" })
    );
    fireEvent.change(
      within(addAudioPanel()).getByLabelText("Date of the hearing"),
      { target: { value: "2026-11-12" } }
    );
  };
  const expectRecordingToAddKept = () => {
    expect(
      within(addAudioPanel()).getByText("Selected: day3.mp3")
    ).toBeDefined();
    expect(
      within(addAudioPanel()).getByDisplayValue("2026-11-12")
    ).toBeDefined();
  };

  it("keeps a recording being added when the only recording's transcript arrives", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={STILL_BEING_TRANSCRIBED()} />);
    await chooseRecordingToAdd(user);
    fetchMock.mockResolvedValue(ok({ job: job("day-1") }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expectRecordingToAddKept();
  });

  it("keeps a case reference being changed, and a recording being added, when the day left is still being transcribed", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 204,
      json: () => Promise.reject(),
    });
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1"),
          job("day-2", { status: "PROCESSING", segments: undefined }),
        ])}
      />
    );
    await typeCaseReference(user);
    await chooseRecordingToAdd(user);

    await user.click(screen.getByRole("button", { name: "Delete day 1" }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    expect(
      await screen.findByText(/Transcription is still in progress/)
    ).toBeDefined();
    expect(caseReference().value).toBe("PA/99999/2026");
    expectRecordingToAddKept();
  });
});

describe("a hearing whose first day is still being transcribed", () => {
  it("plays the first day that has a transcript", () => {
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1", { status: "PROCESSING", segments: undefined }),
          job("day-2"),
        ])}
      />
    );
    expect(container.querySelector("audio")?.getAttribute("src")).toBe(
      "/api/audio/day-2"
    );
  });
});

describe("review fixes", () => {
  it("seeks to the latest place asked for while another day's audio loads", () => {
    const { container } = render(
      <HearingDetailView
        initialHearing={hearingOf([
          job("day-1"),
          job("day-2", {
            segments: [
              ...(job("day-2").segments ?? []),
              {
                id: "day-2-s2",
                speaker: "Judge",
                speakerColor: "#000000",
                text: "Later.",
                startTime: 20,
                duration: 5,
              },
            ],
          }),
        ])}
      />
    );
    const day2 = daySection(2);
    fireEvent.click(within(day2).getByRole("button", { name: "0:03" }));
    fireEvent.click(within(day2).getByRole("button", { name: "0:20" }));

    const audio = container.querySelector("audio") as HTMLAudioElement;
    Object.defineProperty(audio, "duration", { value: 60, configurable: true });
    fireEvent(audio, new Event("loadedmetadata"));
    expect(audio.currentTime).toBe(20);
  });

  it("keeps playing the day it fell back to when the day it had selected finishes", async () => {
    vi.useFakeTimers();
    const hearing = hearingOf([
      job("day-1", { status: "PROCESSING", segments: undefined }),
      job("day-2", { status: "PROCESSING", segments: undefined }),
    ]);
    fetchMock.mockImplementation(async (url: string) =>
      ok({ job: url.endsWith("day-2") ? job("day-2") : { ...hearing.days[0] } })
    );
    const { container } = render(
      <HearingDetailView initialHearing={hearing} />
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(container.querySelector("audio")?.getAttribute("src")).toBe(
      "/api/audio/day-2"
    );

    fetchMock.mockImplementation(async () => ok({ job: job("day-1") }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(container.querySelector("audio")?.getAttribute("src")).toBe(
      "/api/audio/day-2"
    );
  });

  it("keeps a day's segments mounted when the hearing gains a second day", async () => {
    multiDay = true;
    fetchMock.mockResolvedValue(
      ok(
        {
          job: job("day-2", {
            status: "PENDING",
            segments: undefined,
            hearingId: "day-1",
            hearingDate: "2026-11-11",
          }),
        },
        201
      )
    );
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);
    const before = screen.getByText("Said on day-1.");

    const panel = screen.getByRole("region", {
      name: "Add audio to this hearing",
    });
    await user.upload(
      within(panel).getByLabelText("Audio file input"),
      new File(["bytes"], "day2.mp3", { type: "audio/mpeg" })
    );
    await user.click(
      within(panel).getByRole("button", { name: "Add to this hearing" })
    );

    expect(
      await screen.findByRole("heading", { name: /^Day 2,/ })
    ).toBeDefined();
    expect(screen.getByText("Said on day-1.")).toBe(before);
  });
});

// DIAAT-459: a day of the hearing is a date, and its recordings are numbered.
describe("recordings of one date", () => {
  const PLACES = [
    {
      hearingDayNumber: 1,
      recordingNumber: 1,
      recordingsOnDay: 2,
      recordingStartedAt: "2026-11-10T10:02:11Z",
    },
    {
      hearingDayNumber: 1,
      recordingNumber: 2,
      recordingsOnDay: 2,
      recordingStartedAt: "2026-11-10T14:05:30Z",
      recordingFileIndex: 1,
    },
    { hearingDayNumber: 2, recordingNumber: 1, recordingsOnDay: 1 },
  ];
  const SAME_DATE = () => {
    const hearing = hearingOf(
      [job("am"), job("pm"), job("next")],
      ["2026-11-10", "2026-11-10", "2026-11-11"]
    );
    return {
      ...hearing,
      days: hearing.days.map((day, i) => ({ ...day, ...PLACES[i] })),
    };
  };

  it("labels each by its date, its place among the date's recordings and when it started", () => {
    render(<HearingDetailView initialHearing={SAME_DATE()} />);

    expect(
      screen.getByRole("heading", {
        name: "Day 1, 10 November 2026, Recording 1 of 2, started 10:02",
      })
    ).toBeDefined();
    expect(
      screen.getByText(
        "Day 1 · 10 November 2026 · Recording 2 of 2 · started 14:05 · file 2"
      )
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { name: "Day 2, 11 November 2026" })
    ).toBeDefined();
    expect(
      screen.getByRole("option", {
        name: "Day 1, 10 November 2026, Recording 2 of 2, started 14:05, file 2 (pm.mp3)",
      })
    ).toBeDefined();
    expect(
      screen.getByText("Day 1, recording 1", { selector: "aside p" })
    ).toBeDefined();
  });

  it("deletes a recording of a date as a recording, and a date's only one as a day", () => {
    multiDay = true;
    render(<HearingDetailView initialHearing={SAME_DATE()} />);

    const second = screen.getByRole("region", { name: /Recording 2 of 2/ });
    expect(
      within(second).getByRole("button", {
        name: "Delete recording 2 of day 1",
      }).textContent
    ).toBe("Delete recording");
    expect(
      within(daySection(2)).getByRole("button", { name: "Delete day 2" })
        .textContent
    ).toBe("Delete day");
    expect(
      within(second).getByRole("button", { name: "Listen to this recording" })
    ).toBeDefined();
    expect(
      within(daySection(2)).getByRole("button", { name: "Listen to this day" })
    ).toBeDefined();
  });
});

describe("the date of a one-day hearing", () => {
  it("says when the recording started", () => {
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(
          job("day-1", { recordingStartedAt: "2026-11-10T14:05:30Z" })
        )}
      />
    );
    expect(screen.getByText(/Date of the hearing/).textContent).toBe(
      "Date of the hearing: 10 November 2026 · started 14:05"
    );
  });

  it("says the date the recording started when it is not the hearing's", () => {
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(
          job("day-1", { recordingStartedAt: "2026-11-09T14:05:30Z" })
        )}
      />
    );
    expect(screen.getByText(/Date of the hearing/).textContent).toBe(
      "Date of the hearing: 10 November 2026 · started 9 November 2026, 14:05"
    );
  });
});

describe("an empty transcript", () => {
  it("is a recording's when its date has several, else the day's", () => {
    const empty = {
      ...job("pm", { segments: undefined }),
      hearingId: "pm",
      hearingDate: "2026-11-10",
      dayNumber: 2,
    };
    const { rerender } = render(
      <DayWithoutTranscript
        day={{
          ...empty,
          hearingDayNumber: 1,
          recordingNumber: 2,
          recordingsOnDay: 2,
        }}
      />
    );
    expect(
      screen.getByText("This recording’s transcript has no content to display.")
    ).toBeDefined();
    rerender(<DayWithoutTranscript day={empty} />);
    expect(
      screen.getByText("This day’s transcript has no content to display.")
    ).toBeDefined();
  });
});

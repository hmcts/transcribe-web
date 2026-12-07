import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf, oneDayHearing } from "../hearing-fixtures";

// DIAAT-457: the hearing comes without transcripts; the page loads the
// transcript of the day it shows, one day at a time.

vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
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
      wordsTranscribed: 3,
      lowConfidenceCount: 0,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
    ...overrides,
  };
}

/** A day as the hearing brings it: no transcript, nor what comes from one. */
function unloaded(id: string, overrides: Partial<TranscriptionJob> = {}) {
  return job(id, {
    segments: undefined,
    accuracy: undefined,
    lowConfidenceSegments: undefined,
    ...overrides,
  });
}

function respond(body: unknown, status = 200) {
  return { ok: status < 400, status, json: () => Promise.resolve(body) };
}

let fetchMock: ReturnType<typeof vi.fn>;
let jobs: Record<string, TranscriptionJob | number>;

async function serveJobs(url: string) {
  const id = url.match(/^\/api\/jobs\/([^/?]+)$/)?.[1];
  const found = id ? jobs[id] : undefined;
  if (typeof found === "number") return respond({}, found);
  return found ? respond({ job: found }) : respond({}, 404);
}

beforeEach(() => {
  jobs = {};
  fetchMock = vi.fn(serveJobs);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const jobReads = () =>
  fetchMock.mock.calls
    .map((call) => call[0] as string)
    .filter((url) => url.startsWith("/api/jobs/"));

const daySection = (n: number) =>
  screen.getByRole("region", { name: new RegExp(`^Day ${n},`) });

describe("a hearing loaded without transcripts", () => {
  it("loads only the selected day's transcript", async () => {
    jobs = { "day-1": job("day-1"), "day-2": job("day-2") };
    render(
      <HearingDetailView
        initialHearing={hearingOf([unloaded("day-1"), unloaded("day-2")])}
      />
    );

    expect(
      await within(daySection(1)).findByText("Said on day-1.")
    ).toBeDefined();
    expect(
      within(daySection(2)).getByRole("button", {
        name: "Show the transcript of day 2",
      })
    ).toBeDefined();
    expect(screen.queryByText("Said on day-2.")).toBeNull();
    expect(jobReads()).toEqual(["/api/jobs/day-1"]);
    // A total over the hearing would count day 1 only.
    expect(screen.queryByText(/segments$/)).toBeNull();
  });

  it("says the modification history covers only the days loaded", async () => {
    jobs = { "day-1": job("day-1"), "day-2": job("day-2") };
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([unloaded("day-1"), unloaded("day-2")])}
      />
    );
    await screen.findByText("Said on day-1.");

    await user.click(
      screen.getByRole("button", { name: /Modification history/ })
    );
    expect(
      screen.getByText(/Show another day's transcript to include its actions/)
    ).toBeDefined();

    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 2" })
    );
    expect(
      await screen.findByText(/^All correction, rollback and accept-all/)
    ).toBeDefined();
  });

  it("keeps saying a day is loading while another day is chosen", async () => {
    jobs = { "day-1": job("day-1"), "day-3": job("day-3") };
    const { promise: day2Read, resolve: finishDay2 } =
      Promise.withResolvers<unknown>();
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/jobs/day-2") {
        await day2Read;
        return respond({ job: job("day-2") });
      }
      return serveJobs(url);
    });
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          unloaded("day-1"),
          unloaded("day-2"),
          unloaded("day-3"),
        ])}
      />
    );
    await screen.findByText("Said on day-1.");

    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 2" })
    );
    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 3" })
    );
    await screen.findByText("Said on day-3.");

    expect(within(daySection(2)).getByRole("status").textContent).toBe(
      "Loading the transcript..."
    );
    finishDay2(undefined);
    expect(
      await within(daySection(2)).findByText("Said on day-2.")
    ).toBeDefined();
  });

  it("loads another day's transcript when it is asked for", async () => {
    jobs = { "day-1": job("day-1"), "day-2": job("day-2") };
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([unloaded("day-1"), unloaded("day-2")])}
      />
    );
    await screen.findByText("Said on day-1.");

    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 2" })
    );

    expect(
      await within(daySection(2)).findByText("Said on day-2.")
    ).toBeDefined();
    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expect(jobReads()).toEqual(["/api/jobs/day-1", "/api/jobs/day-2"]);
    expect(screen.getByText("2 segments")).toBeDefined();
  });

  it("starts with the first transcribed day, not one still in progress", async () => {
    jobs = { "day-2": job("day-2") };
    render(
      <HearingDetailView
        initialHearing={hearingOf([
          unloaded("day-1", { status: "PROCESSING" }),
          unloaded("day-2"),
        ])}
      />
    );

    expect(
      await within(daySection(2)).findByText("Said on day-2.")
    ).toBeDefined();
    expect(jobReads()).toEqual(["/api/jobs/day-2"]);
  });

  it("says when a transcript could not be loaded, and tries again", async () => {
    jobs = { "day-1": 502 };
    const user = userEvent.setup();
    render(
      <HearingDetailView initialHearing={oneDayHearing(unloaded("day-1"))} />
    );

    expect(
      await screen.findByText("This transcript could not be loaded.")
    ).toBeDefined();

    jobs = { "day-1": job("day-1") };
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Said on day-1.")).toBeDefined();
    expect(jobReads()).toEqual(["/api/jobs/day-1", "/api/jobs/day-1"]);
  });

  it("shows a loaded day with an empty transcript as having no content", async () => {
    jobs = { "day-1": unloaded("day-1") };
    render(
      <HearingDetailView initialHearing={oneDayHearing(unloaded("day-1"))} />
    );

    expect(screen.getByRole("status").textContent).toBe(
      "Loading the transcript..."
    );
    expect(await screen.findByText(/no content to display/i)).toBeDefined();
    await waitFor(() => expect(jobReads()).toEqual(["/api/jobs/day-1"]));
  });

  it("loads no other day when the selected day's transcript is empty", async () => {
    jobs = { "day-1": unloaded("day-1"), "day-2": job("day-2") };
    render(
      <HearingDetailView
        initialHearing={hearingOf([unloaded("day-1"), unloaded("day-2")])}
      />
    );

    expect(
      await within(daySection(1)).findByText(/no content to display/i)
    ).toBeDefined();
    expect(
      within(daySection(2)).getByRole("button", {
        name: "Show the transcript of day 2",
      })
    ).toBeDefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jobReads()).toEqual(["/api/jobs/day-1"]);
  });

  it("tries a failed day again when it is chosen in the day selector", async () => {
    jobs = { "day-1": job("day-1"), "day-2": 502 };
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={hearingOf([unloaded("day-1"), unloaded("day-2")])}
      />
    );
    await screen.findByText("Said on day-1.");
    await user.click(
      screen.getByRole("button", { name: "Show the transcript of day 2" })
    );
    expect(
      await screen.findByText("This transcript could not be loaded.")
    ).toBeDefined();

    jobs["day-2"] = job("day-2");
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Show" }),
      "day-2"
    );

    expect(await screen.findByText("Said on day-2.")).toBeDefined();
    expect(jobReads()).toEqual([
      "/api/jobs/day-1",
      "/api/jobs/day-2",
      "/api/jobs/day-2",
    ]);
  });

  it("asks for nothing more when the hearing came with its transcripts", async () => {
    render(
      <HearingDetailView
        initialHearing={hearingOf([job("day-1"), job("day-2")])}
      />
    );

    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expect(screen.getByText("Said on day-2.")).toBeDefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(jobReads()).toEqual([]);
  });
});

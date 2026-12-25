import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { JobsTable } from "@/components/recording/jobs-table/jobs-table";
import type { HearingRow } from "@/lib/recording/hearing-rows";
import { MOCK_JOBS } from "@/lib/recording/mock-data";
import type { HearingDaySummary } from "@/lib/recording/types";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/recording/base-path", () => ({
  apiPath: (p: string) => `http://localhost${p}`,
}));

describe("JobsTable", () => {
  it("shows empty state message when no jobs", () => {
    render(<JobsTable jobs={[]} />);
    expect(screen.getByText(/no transcription jobs yet/i)).toBeDefined();
  });

  it("renders a row for each job", () => {
    render(<JobsTable jobs={MOCK_JOBS} />);
    for (const job of MOCK_JOBS) {
      expect(screen.getByText(job.caseReference)).toBeDefined();
    }
  });

  it("shows transcript link for COMPLETED jobs", () => {
    const completedJobs = MOCK_JOBS.filter((j) => j.status === "COMPLETED");
    render(<JobsTable jobs={completedJobs} />);
    expect(screen.getAllByText(/view transcript/i).length).toBe(
      completedJobs.length
    );
  });

  it("shows a details link for non-completed jobs", () => {
    const failedJobs = MOCK_JOBS.filter((j) => j.status === "FAILED");
    render(<JobsTable jobs={failedJobs} />);
    expect(screen.getAllByText(/view details/i).length).toBe(failedJobs.length);
  });

  it("shows a time-derived percentage alongside the progress bar for processing jobs", () => {
    // Just submitted with a known audio duration, so the bar is early (a low,
    // non-overrun percentage) and derived from the Azure 5x model, not a static
    // status placeholder.
    const processingJob = {
      ...MOCK_JOBS[0],
      id: "job-processing-test",
      status: "PROCESSING" as const,
      uploadedAt: new Date().toISOString(),
      audioDurationSeconds: 9360,
    };
    render(<JobsTable jobs={[processingJob]} />);
    expect(screen.getByRole("progressbar")).toBeDefined();
    expect(screen.getByText(/^\d{1,2}%$/)).toBeDefined();
  });

  it("gives each row a real, keyboard/screen-reader accessible link", () => {
    const completedJob = { ...MOCK_JOBS[0], status: "COMPLETED" as const };
    render(<JobsTable jobs={[completedJob]} />);
    const link = screen.getByRole("link", { name: /view transcript/i });
    // The transcript page lives under app/recording/ — a bare /jobs/<id>
    // has no page and 404s.
    expect(link.getAttribute("href")).toBe(
      `/recording/jobs/${completedJob.id}`
    );
  });

  it("navigates to the job's transcript page under /recording when a row is clicked", async () => {
    push.mockClear();
    const completedJob = { ...MOCK_JOBS[0], status: "COMPLETED" as const };
    render(<JobsTable jobs={[completedJob]} />);

    await userEvent.click(screen.getByText(completedJob.caseReference));

    expect(push).toHaveBeenCalledWith(`/recording/jobs/${completedJob.id}`);
  });

  it("keeps rows queryable by their table row role", () => {
    render(<JobsTable jobs={[MOCK_JOBS[0]]} />);
    expect(screen.getAllByRole("row").length).toBeGreaterThan(0);
  });

  it("renders a delete button for each job", () => {
    render(<JobsTable jobs={MOCK_JOBS} onDelete={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: /delete/i }).length).toBe(
      MOCK_JOBS.length
    );
  });

  it("calls onDelete after a confirmed deletion", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 204 })
    );

    const oneJob = [MOCK_JOBS[0]];
    render(<JobsTable jobs={oneJob} onDelete={onDelete} />);

    await user.click(screen.getByRole("button", { name: /delete/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(oneJob[0].id));
    vi.unstubAllGlobals();
  });
});

describe("JobsTable run metadata popover", () => {
  const jobWithMetadata = MOCK_JOBS[0];

  it("reveals audio length, transcription time, and model on file name click", async () => {
    const user = userEvent.setup();
    render(<JobsTable jobs={[jobWithMetadata]} />);

    const trigger = screen.getByRole("button", {
      name: new RegExp(
        `transcription run details for ${jobWithMetadata.audioFileName}`,
        "i"
      ),
    });

    // Not visible until opened.
    expect(screen.queryByText(/audio length/i)).toBeNull();

    await user.click(trigger);

    expect(screen.getByText(/audio length/i)).toBeDefined();
    expect(screen.getByText(/transcription time/i)).toBeDefined();
    expect(screen.getByText(/^model$/i)).toBeDefined();
    // Prefers the server-resolved friendly name over the raw self URL.
    expect(
      screen.getByText(jobWithMetadata.modelDisplayName as string)
    ).toBeDefined();
  });

  it("prefers the resolved friendly name and links to public Speech docs", async () => {
    const job = {
      ...MOCK_JOBS[0],
      modelIdentifier:
        "https://uksouth.cognitiveservices.azure.com/speechtotext/v3.2/models/base/guid",
      modelDisplayName: "Base model — en-GB",
    };
    const user = userEvent.setup();
    render(<JobsTable jobs={[job]} />);

    await user.click(
      screen.getByRole("button", { name: /transcription run details/i })
    );

    expect(screen.getByText("Base model — en-GB")).toBeDefined();
    // The raw self URL is never rendered as visible text.
    expect(screen.queryByText(job.modelIdentifier as string)).toBeNull();
    const docsLink = screen.getByRole("link", { name: /about speech models/i });
    expect(docsLink.getAttribute("href")).toContain("learn.microsoft.com");
  });

  it("falls back to the raw model identifier when no friendly name is resolved", async () => {
    const job = {
      ...MOCK_JOBS[0],
      modelIdentifier: "azure-speech-batch-transcription (en-GB)",
      modelDisplayName: undefined,
    };
    const user = userEvent.setup();
    render(<JobsTable jobs={[job]} />);

    await user.click(
      screen.getByRole("button", { name: /transcription run details/i })
    );

    expect(
      screen.getByText("azure-speech-batch-transcription (en-GB)")
    ).toBeDefined();
    // No public-docs link when we only have the raw identifier.
    expect(
      screen.queryByRole("link", { name: /about speech models/i })
    ).toBeNull();
  });

  it("never renders the raw self URL when resolution failed on a URL identifier", async () => {
    const rawSelfUrl =
      "https://uksouth.cognitiveservices.azure.com/speechtotext/v3.2/models/base/guid";
    const job = {
      ...MOCK_JOBS[0],
      modelIdentifier: rawSelfUrl,
      modelDisplayName: undefined,
    };
    const user = userEvent.setup();
    render(<JobsTable jobs={[job]} />);

    await user.click(
      screen.getByRole("button", { name: /transcription run details/i })
    );

    // A neutral label is shown; the raw authenticated URL never appears as
    // visible text nor in the tooltip (title attribute).
    expect(screen.getByText("Azure Speech model")).toBeDefined();
    expect(screen.queryByText(rawSelfUrl)).toBeNull();
    expect(screen.queryByTitle(rawSelfUrl)).toBeNull();
    // No public-docs link without a resolved friendly name.
    expect(
      screen.queryByRole("link", { name: /about speech models/i })
    ).toBeNull();
  });

  it("does not navigate to the transcript when the file name is clicked", async () => {
    const user = userEvent.setup();
    render(<JobsTable jobs={[jobWithMetadata]} />);

    const trigger = screen.getByRole("button", {
      name: new RegExp(
        `transcription run details for ${jobWithMetadata.audioFileName}`,
        "i"
      ),
    });
    await user.click(trigger);

    expect(push).not.toHaveBeenCalled();
  });

  it("shows the file name as plain text when no run metadata is available", () => {
    const jobWithoutMetadata = {
      ...MOCK_JOBS[2],
      audioDurationSeconds: undefined,
      transcriptionDurationSeconds: undefined,
      modelIdentifier: undefined,
    };
    render(<JobsTable jobs={[jobWithoutMetadata]} />);

    expect(
      screen.queryByRole("button", { name: /transcription run details/i })
    ).toBeNull();
    expect(screen.getByText(jobWithoutMetadata.audioFileName)).toBeDefined();
  });

  it("gives the metadata dialog an accessible name", async () => {
    const user = userEvent.setup();
    render(<JobsTable jobs={[jobWithMetadata]} />);

    await user.click(
      screen.getByRole("button", {
        name: new RegExp(
          `transcription run details for ${jobWithMetadata.audioFileName}`,
          "i"
        ),
      })
    );

    const dialog = screen.getByRole("dialog", {
      name: new RegExp(
        `transcription run details for ${jobWithMetadata.audioFileName}`,
        "i"
      ),
    });
    expect(dialog).toBeDefined();
  });

  it("shows a terminal placeholder (not 'In progress…') for a FAILED job missing run details", async () => {
    const failedJob = {
      ...MOCK_JOBS[2], // FAILED
      audioDurationSeconds: 2401,
      transcriptionDurationSeconds: undefined,
      modelIdentifier: undefined,
      modelDisplayName: undefined,
    };
    const user = userEvent.setup();
    render(<JobsTable jobs={[failedJob]} />);

    await user.click(
      screen.getByRole("button", { name: /transcription run details/i })
    );

    expect(screen.queryByText(/in progress/i)).toBeNull();
    // Audio length is still known; the two unknown terminal values render "—".
    expect(screen.getAllByText("—").length).toBe(2);
  });

  it("shows 'In progress…' for a still-processing job missing run details", async () => {
    const processingJob = {
      ...MOCK_JOBS[0],
      status: "PROCESSING" as const,
      audioDurationSeconds: 1200,
      transcriptionDurationSeconds: undefined,
      modelIdentifier: undefined,
      modelDisplayName: undefined,
    };
    const user = userEvent.setup();
    render(<JobsTable jobs={[processingJob]} />);

    await user.click(
      screen.getByRole("button", { name: /transcription run details/i })
    );

    expect(screen.getAllByText(/in progress/i).length).toBe(2);
  });
});

// DIAAT-430: a hearing of several days is one row that lists its days.
describe("JobsTable with a hearing of several days", () => {
  const base = MOCK_JOBS[0];
  function dayOf(
    n: number,
    overrides: Partial<HearingDaySummary> = {}
  ): HearingDaySummary {
    return {
      jobId: n === 1 ? "hearing-1" : `job-${n}`,
      dayNumber: n,
      hearingDate: `2026-11-1${n - 1}`,
      audioFileName: `day${n}.mp3`,
      status: "COMPLETED",
      progressPercent: 100,
      uploadedAt: `2026-11-1${n - 1}T09:00:00Z`,
      audioDurationSeconds: 3600,
      transcriptionDurationSeconds: 600,
      modelDisplayName: "Base model — en-GB",
      ...overrides,
    };
  }
  function severalDays(
    days: HearingDaySummary[],
    overrides: Partial<HearingRow> = {}
  ): HearingRow {
    return {
      ...base,
      id: "hearing-1",
      caseReference: "PA/00001/2026",
      audioFileName: days[0].audioFileName,
      audioDurationSeconds: undefined,
      transcriptionDurationSeconds: undefined,
      modelIdentifier: undefined,
      modelDisplayName: undefined,
      status: "COMPLETED",
      days,
      ...overrides,
    };
  }

  it("shows the number of days instead of one file name", () => {
    render(<JobsTable jobs={[severalDays([dayOf(1), dayOf(2), dayOf(3)])]} />);
    expect(screen.getByText("3 days")).toBeDefined();
    expect(screen.queryByText("day1.mp3")).toBeNull();
  });

  it("lists each day's date, file name and run details in the popover", async () => {
    push.mockClear();
    const user = userEvent.setup();
    render(
      <JobsTable
        jobs={[
          severalDays([
            dayOf(1),
            dayOf(2, {
              status: "FAILED",
              transcriptionDurationSeconds: undefined,
              modelDisplayName: undefined,
            }),
          ]),
        ]}
      />
    );

    await user.click(
      screen.getByRole("button", { name: "2 days for PA/00001/2026" })
    );

    const dialog = screen.getByRole("dialog", {
      name: "2 days for PA/00001/2026",
    });
    const items = within(dialog).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(
      within(items[0]).getByText("Day 1, 10 November 2026", {
        selector: ".sr-only",
      })
    ).toBeDefined();
    expect(
      within(items[0]).getByText("Day 1 · 10 November 2026")
    ).toBeDefined();
    expect(within(items[0]).getByText("day1.mp3")).toBeDefined();
    expect(within(items[0]).getByText("1h 0m 0s")).toBeDefined();
    expect(within(items[0]).getByText("Base model — en-GB")).toBeDefined();
    expect(
      within(items[1]).getByText("Day 2 · 11 November 2026")
    ).toBeDefined();
    expect(within(items[1]).getByText("day2.mp3")).toBeDefined();
    expect(within(items[1]).getByText(/failed/i)).toBeDefined();
    expect(push).not.toHaveBeenCalled();
  });

  it("never shows a day's raw model URL", async () => {
    const rawSelfUrl =
      "https://uksouth.cognitiveservices.azure.com/speechtotext/v3.2/models/base/guid";
    const user = userEvent.setup();
    render(
      <JobsTable
        jobs={[
          severalDays([
            dayOf(1, {
              modelDisplayName: undefined,
              modelIdentifier: rawSelfUrl,
            }),
            dayOf(2),
          ]),
        ]}
      />
    );

    await user.click(
      screen.getByRole("button", { name: "2 days for PA/00001/2026" })
    );

    expect(screen.getByText("Azure Speech model")).toBeDefined();
    expect(screen.queryByText(rawSelfUrl)).toBeNull();
    expect(screen.queryByTitle(rawSelfUrl)).toBeNull();
  });

  it("says how many days are complete and how many failed", () => {
    render(
      <JobsTable
        jobs={[
          severalDays([dayOf(1), dayOf(2), dayOf(3, { status: "FAILED" })]),
        ]}
      />
    );
    expect(screen.getByText("Completed")).toBeDefined();
    expect(screen.getByText("2 of 3 days complete")).toBeDefined();
    expect(screen.getByText("1 day failed")).toBeDefined();
    expect(
      screen.getByRole("link", { name: /view transcript/i })
    ).toBeDefined();
  });

  it("shows the status label in a neutral badge in place of the days note", () => {
    render(
      <JobsTable
        jobs={[
          severalDays(
            [dayOf(1), dayOf(2), dayOf(3, { status: "PROCESSING" })],
            { statusLabel: "2 of 3 days complete" }
          ),
        ]}
      />
    );
    const badge = screen.getByText("2 of 3 days complete");
    expect(badge.className).toContain("bg-secondary");
    expect(screen.getAllByText("2 of 3 days complete")).toHaveLength(1);
    expect(screen.queryByText("Completed")).toBeNull();
    expect(
      screen.getByRole("link", { name: /view transcript/i })
    ).toBeDefined();
  });

  it("shows the progress of the day being transcribed while processing", () => {
    const running = dayOf(2, {
      status: "PROCESSING",
      progressPercent: 30,
      uploadedAt: new Date().toISOString(),
    });
    render(
      <JobsTable
        jobs={[
          severalDays([dayOf(1), running], {
            status: "PROCESSING",
            inFlightDay: {
              ...base,
              id: running.jobId,
              audioFileName: running.audioFileName,
              uploadedAt: running.uploadedAt,
              status: "PROCESSING",
              progressPercent: 30,
              audioDurationSeconds: 3600,
            },
          }),
        ]}
      />
    );
    expect(screen.getByText("Processing…")).toBeDefined();
    expect(screen.getByRole("progressbar")).toBeDefined();
    expect(screen.getByText("1 of 2 days complete")).toBeDefined();
  });

  it("says what a pending recording is doing when the API tells it (DIAAT-435)", () => {
    const pending = {
      ...MOCK_JOBS[0],
      id: "job-pending-test",
      status: "PENDING" as const,
      uploadedAt: new Date().toISOString(),
      progress: { stage: "queued" as const, partsDone: 0 },
    };
    render(<JobsTable jobs={[pending]} />);
    expect(screen.getByText(/Waiting to start/)).toBeDefined();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("shows only the status of a pending recording from an API without progress", () => {
    const pending = {
      ...MOCK_JOBS[0],
      id: "job-pending-test",
      status: "PENDING" as const,
      uploadedAt: new Date().toISOString(),
      progress: undefined,
    };
    render(<JobsTable jobs={[pending]} />);
    expect(screen.queryByText(/Elapsed:/)).toBeNull();
  });

  it("says what the pending day of a hearing of several days is doing", () => {
    const preparing = dayOf(2, {
      status: "PENDING",
      progressPercent: 0,
      uploadedAt: new Date().toISOString(),
    });
    render(
      <JobsTable
        jobs={[
          severalDays([dayOf(1, { status: "PENDING" }), preparing], {
            status: "PENDING",
            inFlightDay: {
              ...base,
              id: preparing.jobId,
              audioFileName: preparing.audioFileName,
              uploadedAt: preparing.uploadedAt,
              status: "PENDING",
              progressPercent: 0,
              progress: { stage: "preparing", partsTotal: 3, partsDone: 0 },
            },
          }),
        ]}
      />
    );
    expect(screen.getByText(/Preparing audio…/)).toBeDefined();
  });

  it("warns that deleting the row deletes every day", async () => {
    const user = userEvent.setup();
    render(
      <JobsTable
        jobs={[severalDays([dayOf(1), dayOf(2)])]}
        onDelete={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /delete/i }));

    expect(
      await screen.findByText(/all 2 days of audio and their transcripts/i)
    ).toBeDefined();
  });

  // DIAAT-459: a day of the hearing is a date.
  describe("by date", () => {
    const sameDate = { hearingDate: "2026-11-10" };

    it("counts the recordings of a date with several", () => {
      render(
        <JobsTable
          jobs={[severalDays([dayOf(1), dayOf(2, sameDate), dayOf(3)])]}
        />
      );
      expect(screen.getByText("2 days, 3 recordings")).toBeDefined();
    });

    it("labels each recording in the popover by its date and start", async () => {
      const user = userEvent.setup();
      render(
        <JobsTable
          jobs={[
            severalDays([
              dayOf(1, {
                hearingDayNumber: 1,
                recordingNumber: 1,
                recordingsOnDay: 2,
                recordingStartedAt: "2026-11-10T10:02:11Z",
              }),
              dayOf(2, {
                ...sameDate,
                hearingDayNumber: 1,
                recordingNumber: 2,
                recordingsOnDay: 2,
                recordingStartedAt: "2026-11-10T14:05:30Z",
              }),
            ]),
          ]}
        />
      );

      await user.click(
        screen.getByRole("button", {
          name: "1 day, 2 recordings for PA/00001/2026",
        })
      );

      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByText(
          "Day 1 · 10 November 2026 · Recording 1 of 2 · started 10:02"
        )
      ).toBeDefined();
      expect(
        within(dialog).getByText(
          "Day 1 · 10 November 2026 · Recording 2 of 2 · started 14:05"
        )
      ).toBeDefined();
    });

    it("warns that deleting the row deletes every recording", async () => {
      const user = userEvent.setup();
      render(
        <JobsTable
          jobs={[severalDays([dayOf(1), dayOf(2, sameDate), dayOf(3)])]}
          onDelete={vi.fn()}
        />
      );

      await user.click(screen.getByRole("button", { name: /delete/i }));

      expect(
        await screen.findByText(
          /all 3 recordings of audio and their transcripts/i
        )
      ).toBeDefined();
    });

    it("shows when the hearing sat: its dates", () => {
      render(
        <JobsTable jobs={[severalDays([dayOf(1), dayOf(2), dayOf(3)])]} />
      );
      expect(screen.getByText("10 to 12 Nov 2026")).toBeDefined();
    });
  });
});

describe("JobsTable hearing date of one recording", () => {
  const one = (overrides: Partial<HearingRow> = {}): HearingRow => ({
    ...MOCK_JOBS[0],
    status: "COMPLETED",
    hearingDate: "2026-12-01",
    ...overrides,
  });

  it("shows the date and when the recording started", () => {
    render(
      <JobsTable
        jobs={[one({ recordingStartedAt: "2026-12-01T14:05:30+00:00" })]}
      />
    );
    expect(screen.getByText("1 Dec 2026")).toBeDefined();
    expect(screen.getByText("started 14:05")).toBeDefined();
  });

  it("shows the date alone when the name says no time", () => {
    render(<JobsTable jobs={[one()]} />);
    expect(screen.getByText("1 Dec 2026")).toBeDefined();
    expect(screen.queryByText(/^started/)).toBeNull();
  });

  it("shows nothing from an API that dates no recording", () => {
    render(<JobsTable jobs={[one({ hearingDate: undefined })]} />);
    expect(screen.queryByText("1 Dec 2026")).toBeNull();
  });

  it("keeps the end of a long file name in view, and the whole name as one text and in its title", () => {
    const name =
      "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4";
    render(<JobsTable jobs={[one({ audioFileName: name })]} />);
    const shown = screen.getByTitle(name);
    expect(within(shown).getByText(name).className).toBe("sr-only");
    const tail = within(shown).getByText("30.000-UTC_0.mp4");
    expect(tail.getAttribute("aria-hidden")).toBe("true");
  });

  it("never cuts a character in two", () => {
    const tail = `😀${"b".repeat(11)}.mp3`;
    render(
      <JobsTable jobs={[one({ audioFileName: `${"a".repeat(20)}${tail}` })]} />
    );
    expect(screen.getByText(tail)).toBeDefined();
  });
});

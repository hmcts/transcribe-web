import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FilterableJobsSection } from "@/components/recording/jobs-table/filterable-jobs-section";
import type { HearingRow } from "@/lib/recording/hearing-rows";
import type { TranscriptionJob } from "@/lib/recording/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const JOBS: TranscriptionJob[] = [
  {
    id: "job-1",
    caseReference: "PA/00001/2026",
    tribunal: "Tribunal",
    audioFileName: "alpha-hearing.mp3",
    uploadedAt: "2026-06-01T09:00:00Z",
    status: "COMPLETED",
  },
  {
    id: "job-2",
    caseReference: "EA/00002/2026",
    tribunal: "Tribunal",
    audioFileName: "beta-hearing.mp3",
    uploadedAt: "2026-06-15T09:00:00Z",
    status: "FAILED",
  },
  {
    id: "job-3",
    caseReference: "RP/00003/2026",
    tribunal: "Tribunal",
    audioFileName: "gamma-hearing.mp3",
    uploadedAt: "2026-06-10T09:00:00Z",
    status: "PROCESSING",
  },
];

function getRows() {
  return screen.getAllByRole("row").slice(1); // drop the header row
}

describe("FilterableJobsSection", () => {
  it("shows every job by default", () => {
    render(<FilterableJobsSection title="Uploads" jobs={JOBS} />);
    expect(getRows()).toHaveLength(3);
  });

  it("filters by case reference or file name search text", async () => {
    const user = userEvent.setup();
    render(<FilterableJobsSection title="Uploads" jobs={JOBS} />);

    await user.type(screen.getByLabelText(/search uploads/i), "beta");

    const rows = getRows();
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText("EA/00002/2026")).toBeDefined();
  });

  it("filters by an unchecked status", async () => {
    const user = userEvent.setup();
    render(<FilterableJobsSection title="Uploads" jobs={JOBS} />);

    await user.click(screen.getByLabelText("Failed"));

    const rows = getRows();
    expect(rows).toHaveLength(2);
    expect(screen.queryByText("EA/00002/2026")).toBeNull();
  });

  it("does not show status checkboxes when every job shares one status", () => {
    render(
      <FilterableJobsSection
        title="Transcripts"
        jobs={JOBS.filter((j) => j.status === "COMPLETED")}
      />
    );
    expect(screen.queryByLabelText("Completed")).toBeNull();
  });

  it("sorts by uploaded date ascending after clicking the header once", async () => {
    const user = userEvent.setup();
    render(<FilterableJobsSection title="Uploads" jobs={JOBS} />);

    await user.click(screen.getByRole("button", { name: /uploaded/i }));

    const rows = getRows();
    expect(within(rows[0]).getByText("PA/00001/2026")).toBeDefined();
    expect(within(rows[2]).getByText("EA/00002/2026")).toBeDefined();
  });

  it("reverses sort direction on a second click of the same header", async () => {
    const user = userEvent.setup();
    render(<FilterableJobsSection title="Uploads" jobs={JOBS} />);

    const header = screen.getByRole("button", { name: /uploaded/i });
    await user.click(header);
    await user.click(header);

    const rows = getRows();
    expect(within(rows[0]).getByText("EA/00002/2026")).toBeDefined();
  });

  it("sorts by case reference alphabetically", async () => {
    const user = userEvent.setup();
    render(<FilterableJobsSection title="Uploads" jobs={JOBS} />);

    await user.click(screen.getByRole("button", { name: /case reference/i }));

    const rows = getRows();
    expect(within(rows[0]).getByText("EA/00002/2026")).toBeDefined();
    expect(within(rows[1]).getByText("PA/00001/2026")).toBeDefined();
    expect(within(rows[2]).getByText("RP/00003/2026")).toBeDefined();
  });

  it("finds a hearing of several days by any day's file name", async () => {
    const user = userEvent.setup();
    const hearing: HearingRow = {
      ...JOBS[0],
      id: "hearing-4",
      caseReference: "HR/00004/2026",
      audioFileName: "first-day.mp3",
      days: [
        {
          jobId: "hearing-4",
          dayNumber: 1,
          hearingDate: "2026-06-01",
          audioFileName: "first-day.mp3",
          status: "COMPLETED",
          progressPercent: 100,
          uploadedAt: "2026-06-01T09:00:00Z",
        },
        {
          jobId: "job-5",
          dayNumber: 2,
          hearingDate: "2026-06-02",
          audioFileName: "second-day.mp3",
          status: "COMPLETED",
          progressPercent: 100,
          uploadedAt: "2026-06-02T09:00:00Z",
        },
      ],
    };
    render(<FilterableJobsSection title="Uploads" jobs={[...JOBS, hearing]} />);

    await user.type(screen.getByLabelText(/search uploads/i), "second-day");

    const rows = getRows();
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText("HR/00004/2026")).toBeDefined();
  });
});

// DIAAT-459: the Transcripts list opens in the order the hearings sat.
describe("FilterableJobsSection by hearing date", () => {
  const dated: HearingRow[] = [
    { ...JOBS[0], status: "COMPLETED", hearingDate: "2026-06-03" },
    {
      ...JOBS[1],
      status: "COMPLETED",
      hearingDate: "2026-06-01",
      recordingStartedAt: "2026-06-01T14:00:00Z",
    },
    {
      ...JOBS[2],
      status: "COMPLETED",
      hearingDate: "2026-06-01",
      recordingStartedAt: "2026-06-01T10:00:00Z",
    },
  ];

  it("starts newest hearing first when told to", () => {
    render(
      <FilterableJobsSection
        title="Transcripts"
        jobs={dated}
        defaultSortKey="hearingDate"
      />
    );
    expect(
      getRows().map((row) => within(row).getAllByRole("cell")[0].textContent)
    ).toEqual(["PA/00001/2026", "EA/00002/2026", "RP/00003/2026"]);
  });

  it("puts the oldest first when its heading is chosen again", async () => {
    const user = userEvent.setup();
    render(
      <FilterableJobsSection
        title="Transcripts"
        jobs={dated}
        defaultSortKey="hearingDate"
      />
    );
    await user.click(screen.getByRole("button", { name: "Hearing date" }));
    expect(
      getRows().map((row) => within(row).getAllByRole("cell")[0].textContent)
    ).toEqual(["RP/00003/2026", "EA/00002/2026", "PA/00001/2026"]);
  });
});

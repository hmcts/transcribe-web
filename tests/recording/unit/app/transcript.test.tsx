import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TranscriptPage from "@/app/recording/jobs/[jobId]/page";
import { setTabContext } from "@/lib/jurisdiction-session";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf, oneDayHearing } from "../hearing-fixtures";

// The page loads its job in the browser, in the tab's jurisdiction (DIAAT-334).

// DIAAT-556: the page may send the visitor on to the workspace (hearing_workspace), so it asks for
// a router; with the flag off (read, and off, as here) it never uses it. The page does not load
// the hearing until the flags have been read, so the read is stood in for.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useFlagsRead: () => true,
  useHearingWorkspace: () => false,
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

const COMPLETED_JOB = {
  id: "job-pa05217-2025",
  caseReference: "PA/05217/2025",
  tribunal: "First-tier Tribunal — Immigration and Asylum Chamber",
  audioFileName: "hearing.wav",
  status: "COMPLETED" as const,
  progressPercent: 100,
  uploadedAt: "2026-01-15T10:00:00Z",
  segments: [
    {
      id: "seg-0",
      speaker: "Judge",
      speakerColor: "#4A90D9",
      text: "This hearing is now in session.",
      startTime: 0,
      duration: 3.5,
    },
  ],
};

let fetchMock: ReturnType<typeof vi.fn>;

// DIAAT-428: the page reads the hearing; a recording is a hearing of one day.
function serve(status: number, job?: TranscriptionJob) {
  fetchMock.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ hearing: job ? oneDayHearing(job) : undefined }),
  });
}

async function renderPage(jobId = COMPLETED_JOB.id) {
  render(await TranscriptPage({ params: Promise.resolve({ jobId }) }));
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  serve(200, COMPLETED_JOB);
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("TranscriptPage", () => {
  it("renders case reference for known job", async () => {
    await renderPage();
    expect(await screen.findByText("PA/05217/2025")).toBeDefined();
  });

  it("renders tribunal name", async () => {
    await renderPage();
    expect(
      await screen.findByText(
        "First-tier Tribunal — Immigration and Asylum Chamber"
      )
    ).toBeDefined();
  });

  it("renders transcript segments", async () => {
    await renderPage();
    expect((await screen.findAllByText("Judge")).length).toBeGreaterThan(0);
  });

  it("asks for the job in the tab's jurisdiction", async () => {
    setTabContext({ jurisdiction: "IAC", role: "Judge" });
    await renderPage();
    await screen.findByText("PA/05217/2025");
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/hearings/${COMPLETED_JOB.id}?transcripts=false`
    );
    expect(fetchMock.mock.calls[0][1].headers["X-Jurisdiction"]).toBe("IAC");
  });

  it("shows not found for an unknown job, or one of another jurisdiction", async () => {
    serve(404);
    await renderPage("unknown");
    expect(
      await screen.findByRole("heading", { name: "Transcript not found" })
    ).toBeDefined();
    expect(screen.queryByText("PA/05217/2025")).toBeNull();
  });

  it("offers to try again when the job cannot be loaded", async () => {
    serve(502);
    await renderPage();
    expect(
      await screen.findByRole("button", { name: "Try again" })
    ).toBeDefined();
  });

  it("shows a fallback message when a completed job has no transcript segments", async () => {
    const empty = { ...COMPLETED_JOB, segments: undefined };
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.startsWith("/api/jobs/")
          ? { job: empty }
          : { hearing: oneDayHearing(empty) },
    }));
    await renderPage();
    expect(await screen.findByText(/no content to display/i)).toBeDefined();
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      `/api/hearings/${COMPLETED_JOB.id}?transcripts=false`,
      `/api/jobs/${COMPLETED_JOB.id}`,
    ]);
  });

  it("shows an in-progress message and does not 404 for a processing job", async () => {
    serve(200, {
      ...COMPLETED_JOB,
      status: "PROCESSING",
      // Recently submitted with a known audio duration -> the time-based
      // progress bar renders (an early, non-overrun percentage).
      uploadedAt: new Date().toISOString(),
      audioDurationSeconds: 9360,
      segments: undefined,
    });
    await renderPage();
    expect(await screen.findByText(/still in progress/i)).toBeDefined();
    expect(screen.getByRole("progressbar")).toBeDefined();
  });

  it("shows the error message and does not 404 for a failed job", async () => {
    serve(200, {
      ...COMPLETED_JOB,
      status: "FAILED",
      segments: undefined,
      errorMessage: "Azure batch transcription submission failed",
    });
    await renderPage();
    expect(await screen.findByText(/transcription failed/i)).toBeDefined();
    expect(
      screen.getByText("Azure batch transcription submission failed")
    ).toBeDefined();
  });

  it("shows not found for a hearing with no days left", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        hearing: { ...oneDayHearing(COMPLETED_JOB), days: [] },
      }),
    });
    await renderPage();
    expect(
      await screen.findByRole("heading", { name: "Transcript not found" })
    ).toBeDefined();
  });

  it("shows every day of a hearing of several days, each under its heading", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        hearing: hearingOf([
          COMPLETED_JOB,
          {
            ...COMPLETED_JOB,
            id: "job-day-2",
            audioFileName: "day2.wav",
            status: "PROCESSING",
            segments: undefined,
          },
        ]),
      }),
    });
    await renderPage();
    expect(
      await screen.findByRole("heading", { name: /^Day 1,/ })
    ).toBeDefined();
    expect(screen.getByRole("heading", { name: /^Day 2,/ })).toBeDefined();
    expect(screen.getByText("This hearing is now in session.")).toBeDefined();
    expect(screen.getByText(/still in progress/i)).toBeDefined();
  });
});

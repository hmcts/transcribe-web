import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-556 (workspace-3): inside the workspace the header owns the back link, the reference (the
// page's one h1), the status and the feedback context; outside it (flag off) the transcript view
// is unchanged.

const feedbackAbout = vi.hoisted(() => vi.fn());
vi.mock("@/providers/feedback", () => ({ useFeedbackAbout: feedbackAbout }));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => true,
  useTranscriptExport: () => false,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { JobStatus, TranscriptionJob } from "@/lib/recording/types";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

function job(id: string, status: JobStatus = "COMPLETED"): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status,
    segments:
      status === "COMPLETED"
        ? [
            {
              id: `${id}-s1`,
              speaker: "Judge",
              speakerColor: "#000000",
              text: `Said on ${id}.`,
              startTime: 3,
              duration: 5,
            },
          ]
        : [],
  };
}

beforeEach(() => {
  feedbackAbout.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => undefined))
  );
});

function renderInWorkspace(jobs: TranscriptionJob[]) {
  const hearing = hearingOf(jobs);
  return render(
    <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        <WorkspaceHeader
          hearingId={hearing.id}
          subject="recording"
          tab="transcript"
          decisionTab={false}
        />
        <HearingDetailView initialHearing={hearing} />
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

describe("the transcript view inside the workspace", () => {
  it("leaves the page one h1 (the header's) and one 'Hearings' link, whatever the layout", () => {
    for (const jobs of [
      [job("day-1")],
      [job("day-1", "PROCESSING")],
      [job("day-1"), job("day-2")],
    ]) {
      const { unmount } = renderInWorkspace(jobs);
      const h1s = screen.getAllByRole("heading", { level: 1 });
      expect(h1s).toHaveLength(1);
      expect(h1s[0].closest('[data-slot="workspace-header"]')).not.toBeNull();
      expect(
        screen.queryByRole("link", { name: /Back to hearing list/ })
      ).toBeNull();
      expect(screen.getAllByRole("link", { name: "Hearings" })).toHaveLength(1);
      unmount();
    }
  });

  it("shows the status once, in the header, not again beside the file name", () => {
    renderInWorkspace([job("day-1", "PROCESSING")]);
    expect(screen.queryByText("Processing…")).toBeNull();
    expect(document.querySelectorAll("[data-status]")).toHaveLength(1);
    // The file name stays.
    expect(screen.getByText("day-1.mp3")).toBeTruthy();
  });

  it("has Change case reference once, in the header under the title, and not in the view (workspace-4)", () => {
    renderInWorkspace([job("day-1")]);
    const openers = screen.getAllByRole("button", {
      name: /Change case reference/i,
    });
    expect(openers).toHaveLength(1);
    expect(openers[0].closest('[data-slot="workspace-header"]')).not.toBeNull();
  });

  it("names the hearing for the feedback form from the workspace's provider, once and not from the view (DIAAT-461)", () => {
    renderInWorkspace([job("day-1")]);
    const named = feedbackAbout.mock.calls
      .map(([about]) => about)
      .filter((about) => about !== null);
    expect(new Set(named.map((about) => JSON.stringify(about)))).toEqual(
      new Set([
        JSON.stringify({
          hearingId: "day-1",
          dayId: "day-1",
          label: "PA/00001/2026, 10 November 2026",
        }),
      ])
    );
    // The view itself passes null inside a workspace, so the two never fight over it.
    expect(feedbackAbout.mock.calls.some(([about]) => about === null)).toBe(
      true
    );
  });

  it("names no day for a hearing of several days", () => {
    renderInWorkspace([job("day-1"), job("day-2")]);
    const named = feedbackAbout.mock.calls
      .map(([about]) => about)
      .filter((about) => about !== null);
    expect(named.length).toBeGreaterThan(0);
    for (const about of named) {
      expect(about).toEqual({
        hearingId: "day-1",
        dayId: null,
        label: "PA/00001/2026, 2 days",
      });
    }
  });
});

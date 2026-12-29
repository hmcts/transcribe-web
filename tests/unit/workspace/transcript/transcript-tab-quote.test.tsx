import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-545 (decision-19): the Transcript tab hands each passage's job (its day), segment id, time and
// day name to the Quote button, and the badge follows the quotes of the decision. The tab itself is the
// real one; the decision client is answered by the test.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  addQuote: vi.fn(),
  removeQuote: vi.fn(),
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  addQuote: h.addQuote,
  removeQuote: h.removeQuote,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => true,
}));
vi.mock("@/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import { QuotesProvider } from "@/components/workspace/decision/use-quotes";
import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { Quote } from "@/lib/decision/types";
import type { TranscriptionJob } from "@/lib/recording/types";
import { completeDocument } from "../../../fixtures/decision-document";
import { hearingOf } from "../../../recording/unit/hearing-fixtures";
import "../dom-matchers";
import "./render-tab";

const seg = (c: string) => `seg_${c.repeat(32)}`;

function job(id: string, segmentId: string, text: string): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    segments: [
      {
        id: segmentId,
        speaker: "Judge",
        speakerColor: "#000000",
        text,
        startTime: 3,
        duration: 5,
      },
    ],
    accuracy: {
      confidenceScore: 90,
      wordsTranscribed: 10,
      lowConfidenceCount: 0,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
  };
}

function renderTab(jobs: TranscriptionJob[]) {
  const hearing = hearingOf(jobs);
  return render(
    <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
      <TranscriptHandleProvider>
        <QuotesProvider hearingId="hearing-1">
          <TranscriptTab />
        </QuotesProvider>
      </TranscriptHandleProvider>
    </HearingWorkspaceProvider>
  );
}

const quote = (over: Partial<Quote>): Quote => ({
  id: "q-1",
  recording_id: "day-2",
  day: "2026-11-11",
  segment_id: seg("b"),
  start_time: 3,
  speaker: "Judge",
  text: "Said on day two.",
  section_tag: "Evidence",
  unconfirmed_words: false,
  segment_present: true,
  ...over,
});

beforeEach(() => {
  h.getDecision.mockReset();
  h.addQuote.mockReset();
  h.removeQuote.mockReset();
  h.getDecision.mockResolvedValue(completeDocument());
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
  );
});

describe("Quote on the Transcript tab", () => {
  it("names the day on a hearing of several days and quotes the passage of that day", async () => {
    const user = userEvent.setup();
    h.addQuote.mockResolvedValue({
      ...completeDocument(),
      state: "draft",
      quotes: [quote({})],
    });
    renderTab([
      job("day-1", seg("a"), "Said on day one."),
      job("day-2", seg("b"), "Said on day two."),
    ]);

    const first = await screen.findByRole("button", {
      name: "Quote passage at day 1, 0:03 in the decision",
    });
    const second = screen.getByRole("button", {
      name: "Quote passage at day 2, 0:03 in the decision",
    });
    expect(first).toBeDefined();
    await user.click(second);

    expect(h.addQuote).toHaveBeenCalledWith("hearing-1", {
      job_id: "day-2",
      segment_id: seg("b"),
    });
    await screen.findByRole("button", {
      name: "Quoted passage at day 2, 0:03 in the decision",
    });
    // The badge is on the day-2 passage only.
    expect(screen.getAllByText("In decision")).toHaveLength(1);
    expect(
      screen.getByRole("button", {
        name: "Quote passage at day 1, 0:03 in the decision",
      })
    ).not.toHaveAttribute("aria-pressed");
  });

  it("does not name a day on a hearing of one day", async () => {
    renderTab([job("day-1", seg("a"), "Said on day one.")]);
    expect(
      await screen.findByRole("button", {
        name: "Quote passage at 0:03 in the decision",
      })
    ).toBeDefined();
  });

  it("draws the tab exactly as before when there is no provider", async () => {
    const hearing = hearingOf([job("day-1", seg("a"), "Said on day one.")]);
    render(
      <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
        <TranscriptHandleProvider>
          <TranscriptTab />
        </TranscriptHandleProvider>
      </HearingWorkspaceProvider>
    );
    await screen.findByText("Said on day one.");
    expect(screen.queryByRole("button", { name: /^Quoted? / })).toBeNull();
    expect(screen.queryByText("In decision")).toBeNull();
    await waitFor(() => expect(h.getDecision).not.toHaveBeenCalled());
  });
});

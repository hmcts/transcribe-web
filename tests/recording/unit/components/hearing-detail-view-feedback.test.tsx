import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf, oneDayHearing } from "../hearing-fixtures";

// DIAAT-461: the feedback form names the hearing this page shows as the page
// does: its case reference, and its date or how many days it has.

const feedbackAbout = vi.hoisted(() => vi.fn());
vi.mock("@/providers/feedback", () => ({ useFeedbackAbout: feedbackAbout }));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => true,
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
    ...overrides,
  };
}

beforeEach(() => {
  feedbackAbout.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => undefined))
  );
});

describe("the hearing page and the feedback form (DIAAT-461)", () => {
  it("names a hearing of one day by its case reference and date", () => {
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    expect(feedbackAbout).toHaveBeenLastCalledWith({
      hearingId: "day-1",
      dayId: "day-1",
      label: "PA/00001/2026, 10 November 2026",
    });
  });

  it("names no day of a hearing of several days: each day's transcript is on the page", () => {
    const hearing = hearingOf([
      job("day-1", { status: "PROCESSING", segments: [] }),
      job("day-2"),
    ]);
    render(<HearingDetailView initialHearing={hearing} />);

    expect(feedbackAbout).toHaveBeenLastCalledWith({
      hearingId: "day-1",
      dayId: null,
      label: "PA/00001/2026, 2 days",
    });
  });
});

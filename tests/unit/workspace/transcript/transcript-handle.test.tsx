import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
}));

import {
  type TranscriptHandle,
  TranscriptHandleProvider,
  useProvideTranscriptHandle,
  useTranscriptHandle,
} from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf } from "../../../recording/unit/hearing-fixtures";

// DIAAT-557 (workspace-5): what the Transcript tab lets the shell's drawers (workspace-8) reach.

function job(
  id: string,
  ...rest: Partial<TranscriptionJob>[]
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
    ...Object.assign({}, ...rest),
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
let seen: TranscriptHandle | null;

function handle(): TranscriptHandle {
  if (!seen) throw new Error("no handle");
  return seen;
}

function Reader() {
  seen = useTranscriptHandle();
  return <p>{seen ? `handle for ${seen.activeDayId}` : "no handle"}</p>;
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  seen = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the handle", () => {
  it("is empty with no tab, and a publisher outside a provider does nothing", () => {
    function Publisher() {
      useProvideTranscriptHandle({
        activeDayId: "x",
        changesAnswered: 0,
        uploadBaseline: async () => undefined,
        renameSpeaker: async () => undefined,
        seekAndScrollToSegment: () => undefined,
      });
      return null;
    }
    render(<Publisher />);
    render(
      <TranscriptHandleProvider>
        <Reader />
      </TranscriptHandleProvider>
    );
    expect(screen.getByText("no handle")).toBeDefined();
    expect(useTranscriptHandleOutsideProvider()).toBeNull();
  });

  it("is published while the tab is open and gone with it", async () => {
    const hearing = hearingOf([job("day-1"), job("day-2")]);
    const user = userEvent.setup();
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <HearingWorkspaceProvider
          hearingId={hearing.id}
          initialHearing={hearing}
        >
          <TranscriptHandleProvider>
            <Reader />
            <button type="button" onClick={() => setOpen(false)}>
              Leave
            </button>
            {open && <TranscriptTab />}
          </TranscriptHandleProvider>
        </HearingWorkspaceProvider>
      );
    }
    render(<Host />);
    expect(screen.getByText("handle for day-1")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Leave" }));
    expect(screen.getByText("no handle")).toBeDefined();
  });

  it("follows the day in the player", async () => {
    const hearing = hearingOf([job("day-1"), job("day-2")]);
    const user = userEvent.setup();
    render(
      <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
        <TranscriptHandleProvider>
          <Reader />
          <TranscriptTab />
        </TranscriptHandleProvider>
      </HearingWorkspaceProvider>
    );
    await user.click(
      screen.getAllByRole("button", { name: "Listen to this day" })[0]
    );
    expect(screen.getByText("handle for day-2")).toBeDefined();
  });

  it("uploads a baseline through the tab: the raw file, octet-stream, then the day takes the answer", async () => {
    const hearing = hearingOf([job("day-1")]);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          job: job("day-1", {
            accuracy: {
              confidenceScore: 90,
              wordsTranscribed: 100,
              lowConfidenceCount: 0,
              confidenceThreshold: 85,
              hasCorrections: false,
              hasBaseline: true,
              baselineWordErrorRate: 8.3,
            },
          }),
        }),
    });
    render(
      <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
        <TranscriptHandleProvider>
          <Reader />
          <TranscriptTab />
        </TranscriptHandleProvider>
      </HearingWorkspaceProvider>
    );
    const file = new File(["words"], "baseline.txt", { type: "text/plain" });

    await act(() => handle().uploadBaseline("day-1", file));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/day-1/baseline");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(file);
    expect(new Headers(init.headers).get("Content-Type")).toBe(
      "application/octet-stream"
    );
    // The change was answered: an open History reads again.
    expect(handle().changesAnswered).toBe(1);
  });

  it("says why a baseline could not be uploaded, in the API's words", async () => {
    const hearing = hearingOf([job("day-1")]);
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: "The file is empty." }),
    });
    render(
      <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
        <TranscriptHandleProvider>
          <Reader />
          <TranscriptTab />
        </TranscriptHandleProvider>
      </HearingWorkspaceProvider>
    );
    await expect(
      act(() =>
        handle().uploadBaseline(
          "day-1",
          new File([""], "b.txt", { type: "text/plain" })
        )
      )
    ).rejects.toThrow("The file is empty.");
  });
});

function useTranscriptHandleOutsideProvider(): TranscriptHandle | null {
  let value: TranscriptHandle | null = null;
  function Probe() {
    value = useTranscriptHandle();
    return null;
  }
  render(<Probe />);
  return value;
}

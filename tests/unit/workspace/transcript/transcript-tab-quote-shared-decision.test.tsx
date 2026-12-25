import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-545, DIAAT-542 (gate phase-3): a quote made on the Transcript tab goes through the workspace's
// one copy of the decision (`DecisionStateProvider`), so the header's badge and Mark as ready / Mark as
// issued see what the quote did: it bumps the server's version and takes a ready decision to draft.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  addQuote: vi.fn(),
  removeQuote: vi.fn(),
  setDecisionStatus: vi.fn(),
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  addQuote: h.addQuote,
  removeQuote: h.removeQuote,
  setDecisionStatus: h.setDecisionStatus,
  createDecision: vi.fn(),
  previewDecision: vi.fn(),
  fetchDecisionFile: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/feedback", () => ({ useFeedbackAbout: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
let persona: MeResponse;
vi.mock("@/providers/access", async () =>
  (await import("../../../access-helpers")).mockAccessModule(() => persona)
);

import {
  DecisionStateProvider,
  useDecisionState,
} from "@/components/workspace/decision/use-decision-state";
import { QuotesProvider } from "@/components/workspace/decision/use-quotes";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { MeResponse } from "@/lib/access/types";
import type { DecisionDocument, Quote } from "@/lib/decision/types";
import type { TranscriptionJob } from "@/lib/recording/types";
import { ME } from "../../../access-helpers";
import { completeDocument } from "../../../fixtures/decision-document";
import { hearingOf } from "../../../recording/unit/hearing-fixtures";
import "../dom-matchers";
import "./render-tab";

const SEGMENT = `seg_${"a".repeat(32)}`;

const jobOf: TranscriptionJob = {
  id: "day-1",
  caseReference: "PA/00001/2026",
  tribunal: "First-tier Tribunal",
  audioFileName: "day-1.mp3",
  uploadedAt: "2026-11-10T09:00:00Z",
  status: "COMPLETED",
  segments: [
    {
      id: SEGMENT,
      speaker: "Judge",
      speakerColor: "#000000",
      text: "Said on day one.",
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

const quote: Quote = {
  id: "q-1",
  recording_id: "day-1",
  day: "2026-11-10",
  segment_id: SEGMENT,
  start_time: 3,
  speaker: "Judge",
  text: "Said on day one.",
  section_tag: "Evidence",
  unconfirmed_words: false,
  segment_present: true,
};

const doc = (
  state: DecisionDocument["state"],
  version: number,
  quotes: Quote[] = []
): DecisionDocument => ({
  ...completeDocument(),
  state,
  version,
  quotes,
  saved_at: "2026-12-15T10:42:00Z",
});

/** The workspace's own buttons for the decision's actions (the Decision tab's rail is not drawn here). */
function Actions() {
  const decision = useDecisionState();
  return (
    <>
      <button type="button" onClick={() => void decision?.markReady()}>
        Mark as ready
      </button>
      <button type="button" onClick={() => void decision?.markIssued()}>
        Mark as issued
      </button>
    </>
  );
}

function renderWorkspace() {
  const hearing = hearingOf([jobOf]);
  return render(
    <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        <DecisionStateProvider enabled hearingId={hearing.id} templateId="t-1">
          <WorkspaceHeader
            hearingId={hearing.id}
            subject="hearing"
            tab="transcript"
            decisionTab
            decisionActions
          />
          <Actions />
          <TranscriptHandleProvider>
            <QuotesProvider hearingId={hearing.id}>
              <TranscriptTab />
            </QuotesProvider>
          </TranscriptHandleProvider>
        </DecisionStateProvider>
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

const badge = () =>
  document.querySelector("[data-status]") as HTMLElement | null;

beforeEach(() => {
  persona = ME.judge;
  for (const mock of Object.values(h)) mock.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
  );
});

describe("Quote on the Transcript tab with the workspace's decision state", () => {
  it("reads the decision once for the workspace, not once more for the quotes", async () => {
    h.getDecision.mockResolvedValue(doc("ready", 3));
    renderWorkspace();
    await screen.findByRole("button", {
      name: "Quote passage at 0:03 in the decision",
    });
    expect(h.getDecision).toHaveBeenCalledTimes(1);
  });

  it("a quote takes the header from Ready to Draft, and Mark as ready sends the new version", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(doc("ready", 3));
    h.addQuote.mockResolvedValue(doc("draft", 4, [quote]));
    h.setDecisionStatus.mockResolvedValue(doc("ready", 5, [quote]));
    renderWorkspace();
    await waitFor(() => expect(badge()).toHaveTextContent("Ready"));

    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 0:03 in the decision",
      })
    );
    await waitFor(() => expect(badge()).toHaveTextContent("Draft"));

    await user.click(screen.getByRole("button", { name: "Mark as ready" }));
    await waitFor(() => expect(h.setDecisionStatus).toHaveBeenCalledTimes(1));
    // The version the quote made (4), not the one the header read first (3): no 409.
    expect(h.setDecisionStatus).toHaveBeenCalledWith(
      expect.any(String),
      "ready",
      4
    );
    await waitFor(() => expect(badge()).toHaveTextContent("Ready"));
  });

  it("a quote that took a ready decision to draft leaves nothing to issue", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(doc("ready", 3));
    h.addQuote.mockResolvedValue(doc("draft", 4, [quote]));
    renderWorkspace();
    await waitFor(() => expect(badge()).toHaveTextContent("Ready"));
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 0:03 in the decision",
      })
    );
    await waitFor(() => expect(badge()).toHaveTextContent("Draft"));
    await user.click(screen.getByRole("button", { name: "Mark as issued" }));
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
  });
});

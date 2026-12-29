import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-545 (decision-19): `TabBody` puts the quotes provider around the Transcript tab only for a
// hearing entity with a template, for a visitor who has the Decision tab. Elsewhere the tab is drawn
// as it always was and the decision is not asked for.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  workspace: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  addQuote: vi.fn(),
  removeQuote: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
vi.mock("@/components/jurisdiction/hearing-recordings-only", () => ({
  HearingRecordingsOnly: ({ children }: { children: React.ReactNode }) =>
    children,
}));
vi.mock("@/components/workspace/decision/decision-tab", () => ({
  DecisionTab: () => null,
}));
vi.mock("@/components/workspace/transcript/recording-states", () => ({
  NoRecordingState: () => null,
}));
vi.mock("@/components/workspace/transcript/transcript-tab", async () => {
  const { useQuotes } = await import(
    "@/components/workspace/decision/use-quotes"
  );
  return {
    TranscriptTab: () => {
      const quotes = useQuotes();
      return (
        <p data-testid="probe">
          {quotes === null
            ? "no quotes"
            : quotes.offered
              ? "offered"
              : "loading"}
        </p>
      );
    },
  };
});

import { TabBody } from "@/components/workspace/tab-body";
import { completeDocument } from "../../fixtures/decision-document";

const entity = (template: unknown = { id: "t-1" }) => ({
  hearingId: "hearing-1",
  hearing: { id: "hearing-1", days: [] },
  record: { template },
});

beforeEach(() => {
  h.getDecision.mockReset();
  h.getDecision.mockResolvedValue(completeDocument());
  h.workspace = entity();
});

describe("TabBody and the quotes provider", () => {
  it("offers quotes to a hearing with a template when the Decision tab applies", async () => {
    render(<TabBody tab="transcript" subject="hearing" decisionTab />);
    await waitFor(() =>
      expect(screen.getByTestId("probe").textContent).toBe("offered")
    );
    expect(h.getDecision).toHaveBeenCalledWith("hearing-1");
  });

  it.each([
    [
      "the Decision tab does not apply (flag off or role)",
      { decisionTab: false },
    ],
  ])("not when %s", async (_name, props) => {
    render(<TabBody tab="transcript" subject="hearing" {...props} />);
    await act(async () => undefined);
    expect(screen.getByTestId("probe").textContent).toBe("no quotes");
    expect(h.getDecision).not.toHaveBeenCalled();
  });

  it("not for a recording hearing (no hearing entity to hold a decision)", async () => {
    render(<TabBody tab="transcript" subject="recording" decisionTab />);
    await act(async () => undefined);
    expect(screen.getByTestId("probe").textContent).toBe("no quotes");
    expect(h.getDecision).not.toHaveBeenCalled();
  });

  it("not for a hearing with no template", async () => {
    h.workspace = entity(null);
    render(<TabBody tab="transcript" subject="hearing" decisionTab />);
    await act(async () => undefined);
    expect(screen.getByTestId("probe").textContent).toBe("no quotes");
    expect(h.getDecision).not.toHaveBeenCalled();
  });

  it("not by default (the prop is optional and off)", async () => {
    render(<TabBody tab="transcript" subject="hearing" />);
    await act(async () => undefined);
    expect(screen.getByTestId("probe").textContent).toBe("no quotes");
    expect(h.getDecision).not.toHaveBeenCalled();
  });
});

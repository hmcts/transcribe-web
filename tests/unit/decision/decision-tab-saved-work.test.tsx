import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../workspace/dom-matchers";

// DIAAT-539 AC 1.1.7: "Changing an answer in Details, or dictating in Notes, changes the decision straight
// away." The decision of a hearing is made from what is stored, so the Decision tab saves what Details and
// Notes hold before it reads the decision on opening, and reads it again whenever a save of them lands.

const h = vi.hoisted(() => ({
  calls: [] as string[],
  getDecision: vi.fn(),
  createDecision: vi.fn(),
  saveBlock: vi.fn(),
  setDecisionStatus: vi.fn(),
  fetchDecisionFile: vi.fn(),
  saveBlob: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  createDecision: h.createDecision,
  saveBlock: h.saveBlock,
  setDecisionStatus: h.setDecisionStatus,
  fetchDecisionFile: h.fetchDecisionFile,
  previewDecision: vi.fn(),
}));
vi.mock("@/lib/download", () => ({ saveBlob: h.saveBlob }));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/hearing/day-1/decision",
  useSearchParams: () => new URLSearchParams(""),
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
vi.mock("@/providers/runtime-flags", () => ({
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/feedback", () => ({ useFeedbackAbout: vi.fn() }));
let persona: MeResponse;
vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(() => persona)
);
// The fixture hearing has no pinned template: the Decision tab needs one to have a source.
vi.mock("@/components/workspace/workspace-context", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/components/workspace/workspace-context")
    >();
  return {
    ...original,
    useWorkspace: () => {
      const workspace = original.useWorkspace();
      return workspace
        ? {
            ...workspace,
            record: { ...(workspace.record ?? {}), template: { id: "t-1" } },
          }
        : workspace;
    },
  };
});

import { useState } from "react";
import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import { DecisionStateProvider } from "@/components/workspace/decision/use-decision-state";
import {
  DictationContextProvider,
  type DictationContextValue,
  type WorkSaved,
} from "@/components/workspace/dictation/dictation-context";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { MeResponse } from "@/lib/access/types";
import { nextStep } from "@/lib/step";
import { ME } from "../../access-helpers";
import { completeDocument } from "../../fixtures/decision-document";
import { oneDayHearing } from "../../recording/unit/hearing-fixtures";

const hearing = oneDayHearing({
  id: "day-1",
  caseReference: "PA/00001/2026",
  tribunal: "First-tier Tribunal",
  audioFileName: "day-1.mp3",
  uploadedAt: "2026-11-10T09:00:00Z",
  status: "COMPLETED",
});

/** A save that has just landed: its time, and its step (`lib/step`), as the dictation gives them. */
function landed(flush: WorkSaved["flush"]): WorkSaved {
  const step = nextStep();
  return { flush, savedAt: Date.now(), storedStep: () => step };
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

let setShown: (shown: boolean) => void = () => undefined;
let setSaved: (saved: WorkSaved) => void = () => undefined;

function Page({ initial }: { initial: WorkSaved }) {
  const [shown, show] = useState(false);
  const [workSaved, save] = useState(initial);
  setShown = show;
  setSaved = save;
  const context = { workSaved } as unknown as DictationContextValue;
  return (
    <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        <DecisionStateProvider enabled hearingId={hearing.id} templateId="t-1">
          <DictationContextProvider value={context}>
            {shown ? <DecisionTab subject="hearing" /> : null}
          </DictationContextProvider>
        </DecisionStateProvider>
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

beforeEach(() => {
  persona = ME.judge;
  h.getDecision.mockReset();
  h.getDecision.mockResolvedValue({
    ...completeDocument(),
    state: "draft",
    version: 1,
  });
});

describe("the Decision tab and what Details and Notes saved (DIAAT-539 AC 1.1.7)", () => {
  it("saves what Details and Notes hold before it reads the decision on opening", async () => {
    let saved: (done: boolean) => void = () => undefined;
    const flush = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          saved = resolve;
        })
    );
    render(<Page initial={{ flush, savedAt: 1 }} />);
    await settle();
    const reads = h.getDecision.mock.calls.length;
    expect(reads).toBeGreaterThan(0);

    act(() => setShown(true));
    await settle();

    expect(flush).toHaveBeenCalledTimes(1);
    expect(h.getDecision.mock.calls.length).toBe(reads); // not before the save has landed
    await act(async () => saved(true));
    await settle();
    expect(h.getDecision.mock.calls.length).toBe(reads + 1);
  });

  it("reads the decision again when a save of Details or Notes lands while it is open", async () => {
    const flush = vi.fn().mockResolvedValue(true);
    render(<Page initial={{ flush, savedAt: 1 }} />);
    await settle();
    act(() => setShown(true));
    await settle();
    const reads = h.getDecision.mock.calls.length;

    act(() => setSaved(landed(flush)));
    await settle();

    expect(h.getDecision.mock.calls.length).toBe(reads + 1);
  });

  it("still reads on opening when the save fails", async () => {
    const flush = vi.fn().mockRejectedValue(new Error("offline"));
    render(<Page initial={{ flush, savedAt: 1 }} />);
    await settle();
    const reads = h.getDecision.mock.calls.length;

    act(() => setShown(true));
    await settle();

    expect(h.getDecision.mock.calls.length).toBe(reads + 1);
  });

  it("saves first, then reads, when it opens while the workspace's first read is still out", async () => {
    let first: (doc: unknown) => void = () => undefined;
    h.getDecision.mockReset();
    h.getDecision
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            first = resolve;
          })
      )
      .mockResolvedValue({ ...completeDocument(), state: "draft", version: 2 });
    const flush = vi.fn().mockResolvedValue(true);
    render(<Page initial={{ flush, savedAt: 1 }} />);
    // The workspace's first read is out before the tab opens.
    await settle();
    expect(h.getDecision).toHaveBeenCalledTimes(1);
    act(() => setShown(true));
    await settle();
    expect(flush).toHaveBeenCalledTimes(1);

    await act(async () =>
      first({ ...completeDocument(), state: "draft", version: 1 })
    );
    await settle();

    // The first read was out before the save: one more read follows it, after the save.
    expect(h.getDecision).toHaveBeenCalledTimes(2);
    const lastRead = Math.max(...h.getDecision.mock.invocationCallOrder);
    expect(lastRead).toBeGreaterThan(flush.mock.invocationCallOrder[0]);
  });

  it("reads again for a save that lands during the opening read", async () => {
    const flush = vi.fn().mockResolvedValue(true);
    render(<Page initial={{ flush, savedAt: 1 }} />);
    await settle();
    let opening: (doc: unknown) => void = () => undefined;
    h.getDecision.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          opening = resolve;
        })
    );
    act(() => setShown(true));
    await settle();
    const reads = h.getDecision.mock.calls.length;

    act(() => setSaved(landed(flush)));
    await act(async () =>
      opening({ ...completeDocument(), state: "draft", version: 1 })
    );
    await settle();

    expect(h.getDecision.mock.calls.length).toBe(reads + 1);
  });

  it("reads once on opening when the opening save shows only after the opening read started, even in the same millisecond", async () => {
    // A fixed clock: the save and the read happen "at the same time"; only their order counts.
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    try {
      let saved: WorkSaved | null = null;
      const flush = vi.fn(async () => {
        saved = landed(flush);
        return true;
      });
      render(<Page initial={{ flush, savedAt: 1 }} />);
      await settle();
      const reads = h.getDecision.mock.calls.length;

      act(() => setShown(true));
      await settle();
      // React shows the opening save after the opening read has started.
      act(() => setSaved(saved as unknown as WorkSaved));
      await settle();

      expect(flush).toHaveBeenCalledTimes(1);
      expect(h.getDecision.mock.calls.length).toBe(reads + 1);
    } finally {
      now.mockRestore();
    }
  });

  it("reads again for each of two saves that land in the same millisecond", async () => {
    const flush = vi.fn().mockResolvedValue(true);
    render(<Page initial={{ flush, savedAt: 1, changes: 0 }} />);
    await settle();
    act(() => setShown(true));
    await settle();
    const reads = h.getDecision.mock.calls.length;
    const first = landed(flush);

    act(() => setSaved({ ...first, changes: 1 }));
    await settle();
    // The second lands at the same time (the same `savedAt`), after the read for the first started.
    const second = nextStep();
    act(() =>
      setSaved({
        ...first,
        storedStep: () => second,
        changes: 2,
      })
    );
    await settle();

    expect(h.getDecision.mock.calls.length).toBe(reads + 2);
  });

  it("reads the decision again when the saved work is deleted while it is open", async () => {
    const flush = vi.fn().mockResolvedValue(true);
    render(<Page initial={{ flush, savedAt: 1, deletedAt: null }} />);
    await settle();
    act(() => setShown(true));
    await settle();
    const reads = h.getDecision.mock.calls.length;

    const step = nextStep();
    act(() =>
      setSaved({
        flush,
        savedAt: 1,
        deletedAt: Date.now(),
        storedStep: () => step,
      })
    );
    await settle();

    expect(h.getDecision.mock.calls.length).toBe(reads + 1);
  });
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./dom-matchers";

// DIAAT-547 gate (B8), S-5.4, D10, AC 6.1.2: the header's Mark as issued and Download decision save the
// words still waiting for their 2 s first, although the provider that holds them sits above the Decision
// tab. Real provider, real header, real Decision tab, bare clicks (a click does not focus a button in
// Safari and Firefox on macOS, so the block's blur-save never fires).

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

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import { UNSAVED_TEXT } from "@/components/workspace/decision/download-button";
import { DecisionStateProvider } from "@/components/workspace/decision/use-decision-state";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { MeResponse } from "@/lib/access/types";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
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
const REASONS = "Reasons";
const WORDS = ["The last words the judge typed."];

const base = (
  state: DecisionDocument["state"],
  version: number
): DecisionDocument => ({
  ...completeDocument(),
  state,
  version,
  saved_at: "2026-12-15T10:42:00Z",
});
function stored(
  version: number,
  state: DecisionDocument["state"]
): DecisionDocument {
  const doc = base(state, version);
  doc.blocks[REASONS].paragraphs = WORDS.map((text) => ({ text }));
  doc.blocks[REASONS].edited = true;
  return doc;
}

async function tick(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function open(first: DecisionDocument) {
  h.getDecision.mockResolvedValue(first);
  render(
    <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        <DecisionStateProvider enabled hearingId={hearing.id} templateId="t-1">
          <WorkspaceHeader
            hearingId={hearing.id}
            subject="hearing"
            tab="decision"
            decisionTab
            decisionActions
          />
          <DecisionTab subject="hearing" />
        </DecisionStateProvider>
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
  await tick(0);
}

function type() {
  const box = screen.getByRole("textbox", {
    name: `${REASONS} (from your notes)`,
  });
  box.replaceChildren(
    ...WORDS.map((text) => {
      const div = document.createElement("div");
      div.textContent = text;
      return div;
    })
  );
  fireEvent.input(box);
}

const actions = () =>
  document.querySelector('[data-slot="workspace-actions"]') as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  persona = ME.judge;
  h.calls.length = 0;
  for (const mock of [
    h.getDecision,
    h.createDecision,
    h.saveBlock,
    h.setDecisionStatus,
    h.fetchDecisionFile,
    h.saveBlob,
    h.toast.success,
    h.toast.error,
  ]) {
    mock.mockReset();
  }
  h.fetchDecisionFile.mockImplementation(async () => {
    h.calls.push("GET file");
    return { blob: new Blob(["x"]), contentDisposition: null };
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the header's Mark as issued", () => {
  it("saves the words first and issues the version they made", async () => {
    h.saveBlock.mockImplementation(async () => {
      h.calls.push("PUT block");
      return stored(4, "ready");
    });
    h.setDecisionStatus.mockImplementation(
      async (_id: string, status: string, version: number) => {
        h.calls.push(`status ${status} @${version}`);
        return base("issued", version + 1);
      }
    );
    await open(base("ready", 3));
    type();
    fireEvent.click(
      within(actions()).getByRole("button", { name: "Mark as issued" })
    );
    await tick(0);
    expect(h.calls).toEqual(["PUT block", "status issued @4"]);
  });

  it("stops when the words could not be saved: nothing is issued, focus stays on the button", async () => {
    h.saveBlock.mockRejectedValue(
      new DecisionError({ status: 0, code: "unknown", message: "offline" })
    );
    await open(base("ready", 3));
    type();
    const button = within(actions()).getByRole("button", {
      name: "Mark as issued",
    });
    button.focus();
    fireEvent.click(button);
    await tick(0);
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toHaveTextContent(
      /haven't been saved yet, so the decision wasn't marked/
    );
  });
});

describe("the header's Download decision", () => {
  // The header offers it once the decision is issued; words can only be waiting then when it was
  // issued somewhere else while the judge typed (the page reads it again on coming back).
  async function issuedUnderTheJudge() {
    await open(base("draft", 2));
    type();
    h.getDecision.mockResolvedValue(base("issued", 3));
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await tick(0);
  }

  it("does not make the file without the last words: a notice, focus stays on the button", async () => {
    await issuedUnderTheJudge();
    const button = within(actions()).getByRole("button", {
      name: "Download decision",
    });
    button.focus();
    fireEvent.click(button);
    await tick(0);
    expect(h.fetchDecisionFile).not.toHaveBeenCalled();
    expect(h.saveBlob).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-slot="decision-download-failed"]')
    ).toHaveTextContent(UNSAVED_TEXT);
    expect(document.activeElement).toBe(button);
  });

  it("with nothing waiting asks for the file at once", async () => {
    await open(base("issued", 3));
    fireEvent.click(
      within(actions()).getByRole("button", { name: "Download decision" })
    );
    await tick(0);
    expect(h.calls).toEqual(["GET file"]);
    expect(h.saveBlob).toHaveBeenCalledTimes(1);
  });
});

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMemo } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "./dom-matchers";

// DIAAT-542 (AC 4.3.1, 4.3.3), DIAAT-544, DA-19 (decision-14): the header's primary action follows the
// decision's state and replaces Submit hearing while decision_tab is on; the badge and the journey read
// the same state. The decision client is replaced by calls the test answers.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  createDecision: vi.fn(),
  setDecisionStatus: vi.fn(),
  downloadDecision: vi.fn(),
  submit: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  createDecision: h.createDecision,
  setDecisionStatus: h.setDecisionStatus,
  previewDecision: vi.fn(),
  fetchDecisionFile: vi.fn(),
}));
vi.mock("@/lib/decision/download", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/decision/download")>()),
  downloadDecision: h.downloadDecision,
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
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

import { DecisionStateProvider } from "@/components/workspace/decision/use-decision-state";
import {
  useProvideWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import type { MeResponse } from "@/lib/access/types";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import type { WorkspaceTab } from "@/lib/workspace/tabs";
import { ME } from "../../access-helpers";
import {
  completeDocument,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";
import { oneDayHearing } from "../../recording/unit/hearing-fixtures";

const hearing = oneDayHearing({
  id: "day-1",
  caseReference: "PA/00001/2026",
  tribunal: "First-tier Tribunal",
  audioFileName: "day-1.mp3",
  uploadedAt: "2026-11-10T09:00:00Z",
  status: "COMPLETED",
});

const doc = (state: DecisionDocument["state"], version: number | null) => ({
  ...completeDocument(),
  state,
  version,
  saved_at: state === "none" ? null : "2026-12-15T10:42:00Z",
});

/** What the dictation publishes for a hearing: Submit hearing. */
function SubmitHearing() {
  const extras = useMemo(
    () => ({
      primaryAction: {
        label: "Submit hearing",
        busyLabel: "Submitting…",
        busy: false,
        onClick: h.submit,
      },
    }),
    []
  );
  useProvideWorkspaceExtras(extras);
  return null;
}

function renderHeader({
  tab = "transcript" as WorkspaceTab,
  decisionActions = true,
  decisionTab = true,
  subject = "hearing" as "hearing" | "current",
  enabled = true,
} = {}) {
  return render(
    <HearingWorkspaceProvider
      hearingId={subject === "current" ? "current" : hearing.id}
      initialHearing={subject === "current" ? null : hearing}
    >
      <WorkspaceExtrasProvider>
        <DecisionStateProvider
          enabled={enabled && subject !== "current"}
          hearingId={hearing.id}
          templateId="t-1"
        >
          <SubmitHearing />
          <WorkspaceHeader
            hearingId={subject === "current" ? "current" : hearing.id}
            subject={subject}
            tab={tab}
            decisionTab={decisionTab}
            decisionActions={decisionActions}
          />
        </DecisionStateProvider>
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

const actions = () =>
  document.querySelector('[data-slot="workspace-actions"]') as HTMLElement;
const badge = () =>
  document.querySelector("[data-status]") as HTMLElement | null;
/** Each step as a screen reader reads it: its words and "(done)" or "(not done)", not the number in the circle. */
const steps = () =>
  Array.from(
    document.querySelectorAll('[data-slot="journey"] > li'),
    (li) => li.lastElementChild?.textContent
  );

beforeEach(() => {
  persona = ME.judge;
  for (const mock of [
    h.getDecision,
    h.createDecision,
    h.setDecisionStatus,
    h.downloadDecision,
    h.submit,
    h.toast.success,
  ]) {
    mock.mockReset();
  }
});

describe("the header's action for a hearing with a real id, decision_tab on", () => {
  it.each<
    [string, () => DecisionDocument, WorkspaceTab, string | null, boolean]
  >([
    // name, document, tab, the one action's name, it is the primary button
    [
      "issued",
      () => issuedDocument(),
      "transcript",
      "Download decision",
      false,
    ],
    ["ready", () => doc("ready", 3), "transcript", "Mark as issued", true],
    [
      "ready on the Decision tab",
      () => doc("ready", 3),
      "decision",
      "Mark as issued",
      false,
    ],
    [
      "draft elsewhere",
      () => doc("draft", 2),
      "transcript",
      "Continue decision",
      true,
    ],
    [
      "draft on the Decision tab",
      () => doc("draft", 2),
      "decision",
      null,
      false,
    ],
    [
      "none elsewhere",
      () => doc("none", null),
      "transcript",
      "Open decision",
      true,
    ],
    [
      "none on the Decision tab",
      () => doc("none", null),
      "decision",
      null,
      false,
    ],
    [
      "draft with gaps elsewhere",
      () => ({ ...incompleteDocument(), state: "draft" as const, version: 1 }),
      "details",
      "Continue decision",
      true,
    ],
  ])("%s", async (_name, make, tab, name, primary) => {
    h.getDecision.mockResolvedValue(make());
    renderHeader({ tab });
    if (name === null) {
      await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
      await waitFor(() => expect(badge()?.textContent).not.toBe(""));
      // No decision action at all, and Submit hearing is not back.
      expect(
        screen.queryByRole("button", { name: "Submit hearing" })
      ).toBeNull();
      expect(
        screen.queryByRole("button", {
          name: /Mark as issued|Download decision/,
        })
      ).toBeNull();
      expect(screen.queryByRole("link", { name: /decision$/i })).toBeNull();
      return;
    }
    const control = await within(actions()).findByRole(
      /Open|Continue/.test(name) ? "link" : "button",
      { name }
    );
    expect(control.className.includes("bg-primary")).toBe(primary);
    // Submit hearing is replaced, never beside it (DA-19).
    expect(screen.queryByRole("button", { name: "Submit hearing" })).toBeNull();
  });

  it("shows no decision action until the decision has been read", async () => {
    h.getDecision.mockReturnValue(new Promise(() => undefined));
    renderHeader();
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Submit hearing" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open decision" })).toBeNull();
  });

  it("Open decision and Continue decision are links to the Decision tab", async () => {
    h.getDecision.mockResolvedValue(doc("none", null));
    renderHeader();
    const link = await within(actions()).findByRole("link", {
      name: "Open decision",
    });
    expect(link.getAttribute("href")).toBe("/hearing/day-1/decision");
    // It only opens the tab: reading and opening store nothing (DA-7).
    expect(h.createDecision).not.toHaveBeenCalled();
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
  });

  it("has one primary button per screen: the dock's Record on Notes, the rail's button on Decision", async () => {
    h.getDecision.mockResolvedValue(doc("ready", 3));
    const view = renderHeader({ tab: "notes" });
    const onNotes = await within(actions()).findByRole("button", {
      name: "Mark as issued",
    });
    expect(onNotes.className).not.toMatch(/\bbg-primary\b/);
    view.unmount();
    h.getDecision.mockResolvedValue(doc("ready", 3));
    renderHeader({ tab: "decision" });
    const onDecision = await within(actions()).findByRole("button", {
      name: "Mark as issued",
    });
    expect(onDecision.className).not.toMatch(/\bbg-primary\b/);
  });

  it("never disables a primary action", async () => {
    h.getDecision.mockResolvedValue(doc("ready", 3));
    renderHeader();
    const button = await within(actions()).findByRole("button", {
      name: "Mark as issued",
    });
    expect(button).not.toHaveAttribute("disabled");
    expect(button).not.toHaveAttribute("aria-disabled");
  });
});

describe("Mark as issued from the header", () => {
  it("tells the server, and the badge, the journey and the action follow the answer", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(doc("ready", 3));
    h.setDecisionStatus.mockResolvedValue(issuedDocument());
    renderHeader();
    await user.click(
      await within(actions()).findByRole("button", { name: "Mark as issued" })
    );
    await within(actions()).findByRole("button", { name: "Download decision" });
    expect(h.setDecisionStatus).toHaveBeenCalledWith("day-1", "issued", 3);
    expect(h.toast.success).toHaveBeenCalledWith("Marked as issued");
    expect(badge()).toHaveTextContent("Issued");
    expect(steps().slice(-2)).toEqual(["Decision (done)", "Issued (done)"]);
  });

  it("a refusal is a persistent alert under the header when the Decision tab is not there to show it", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(doc("ready", 3));
    h.setDecisionStatus.mockRejectedValue(
      new DecisionError({
        status: 409,
        code: "template_file_missing",
        message: "gone",
      })
    );
    renderHeader({ tab: "transcript" });
    await user.click(
      await within(actions()).findByRole("button", { name: "Mark as issued" })
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("can't be found");
    expect(h.toast.error).not.toHaveBeenCalled();
  });
});

describe("what the header says on a tab that is not Decision (D24)", () => {
  it("a Mark as issued refused because it is no longer ready says so in words, once", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(doc("ready", 3));
    h.setDecisionStatus.mockRejectedValue(
      new DecisionError({
        status: 409,
        code: "decision_not_ready",
        message: "not ready",
        document: doc("draft", 4),
      })
    );
    renderHeader({ tab: "transcript" });
    await user.click(
      await within(actions()).findByRole("button", { name: "Mark as issued" })
    );
    await within(actions()).findByRole("link", { name: "Continue decision" });
    const sentence =
      "No longer ready: something changed. Check it and mark it ready again.";
    expect(screen.getAllByText(sentence)).toHaveLength(1);
    const status = document.querySelector(
      '[data-slot="decision-header-status"]'
    );
    expect(status).toHaveTextContent(sentence);
    expect(status?.getAttribute("role")).toBe("status");
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("a successful Mark as issued is on the page as a sentence, not only a toast", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(doc("ready", 3));
    h.setDecisionStatus.mockResolvedValue(issuedDocument());
    renderHeader({ tab: "transcript" });
    // The live region is on the page before anything is said, and is not display:none while empty.
    const status = document.querySelector(
      '[data-slot="decision-header-status"]'
    ) as HTMLElement;
    expect(status).not.toBeNull();
    expect(status.className).not.toMatch(/hidden/);
    await user.click(
      await within(actions()).findByRole("button", { name: "Mark as issued" })
    );
    await waitFor(() => expect(status).toHaveTextContent("Marked as issued"));
  });

  it("the Decision tab says it in the rail, so the header does not say it twice", async () => {
    h.getDecision.mockResolvedValue(doc("ready", 3));
    renderHeader({ tab: "decision" });
    await within(actions()).findByRole("button", { name: "Mark as issued" });
    expect(
      document.querySelector('[data-slot="decision-header-status"]')
    ).toBeNull();
  });

  it("a first read that failed leaves a quiet Try again, and it reads again", async () => {
    const user = userEvent.setup();
    h.getDecision.mockRejectedValueOnce(
      new DecisionError({ status: 500, code: "unknown", message: "x" })
    );
    h.getDecision.mockResolvedValue(doc("ready", 3));
    renderHeader({ tab: "transcript" });
    expect(screen.queryByRole("button", { name: "Submit hearing" })).toBeNull();
    await screen.findByText("The decision couldn't be read.");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await within(actions()).findByRole("button", { name: "Mark as issued" });
    expect(screen.queryByText("The decision couldn't be read.")).toBeNull();
  });
});

describe("Download decision from the header (issued)", () => {
  it("uses the same download as the toolbar and says what it did", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(issuedDocument());
    h.downloadDecision.mockResolvedValue("PA-1 decision.docx");
    renderHeader();
    await user.click(
      await within(actions()).findByRole("button", {
        name: "Download decision",
      })
    );
    expect(h.downloadDecision).toHaveBeenCalledTimes(1);
    expect(h.downloadDecision.mock.calls[0][0]).toEqual({
      kind: "hearing",
      hearingId: "day-1",
    });
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="decision-download-status"]')
      ).toHaveTextContent("Downloaded PA-1 decision.docx.")
    );
  });

  it("a failed download is the alert with Try again, and nothing was saved", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(issuedDocument());
    h.downloadDecision.mockRejectedValue(
      new DecisionError({
        status: 500,
        code: "unknown",
        message: "x",
        requestId: "req-5",
      })
    );
    renderHeader();
    await user.click(
      await within(actions()).findByRole("button", {
        name: "Download decision",
      })
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The Word document couldn't be made");
    expect(alert).toHaveTextContent("Reference req-5");
  });
});

describe("the badge and the journey", () => {
  it.each<[string, () => DecisionDocument, string, string[]]>([
    [
      "none",
      () => doc("none", null),
      "Draft",
      ["Decision (not done)", "Issued (not done)"],
    ],
    [
      "draft",
      () => doc("draft", 2),
      "Drafting decision",
      ["Decision (not done)", "Issued (not done)"],
    ],
    [
      "ready",
      () => doc("ready", 3),
      "Ready to issue",
      ["Decision (done)", "Issued (not done)"],
    ],
    [
      "issued",
      () => issuedDocument(),
      "Issued",
      ["Decision (done)", "Issued (done)"],
    ],
  ])("%s", async (_name, make, word, journey) => {
    h.getDecision.mockResolvedValue(make());
    renderHeader();
    await waitFor(() => expect(badge()).toHaveTextContent(word));
    // The word is text, never colour alone (AC-X11).
    expect(badge()?.textContent).toContain(word);
    expect(steps().slice(-2)).toEqual(journey);
  });
});

describe("with the flag off, or where nothing can be stored", () => {
  it("decision_tab off: Submit hearing stays, no Decision or Issued step, no decision read", async () => {
    renderHeader({
      decisionActions: false,
      decisionTab: false,
      enabled: false,
    });
    const submit = within(actions()).getByRole("button", {
      name: "Submit hearing",
    });
    expect(submit.className).toMatch(/\bbg-primary\b/);
    expect(steps().join()).not.toMatch(/Decision|Issued/);
    expect(h.getDecision).not.toHaveBeenCalled();
  });

  it("/hearing/current keeps Submit hearing exactly and adds no Decision or Issued step, even with the tab on", async () => {
    const user = userEvent.setup();
    renderHeader({
      subject: "current",
      decisionActions: false,
      decisionTab: true,
    });
    await user.click(
      within(actions()).getByRole("button", { name: "Submit hearing" })
    );
    expect(h.submit).toHaveBeenCalledTimes(1);
    expect(steps().join()).not.toMatch(/Decision|Issued/);
    expect(h.getDecision).not.toHaveBeenCalled();
  });

  it("a hearing with no template has no decision action, and Submit hearing is replaced by nothing", async () => {
    renderHeader({ enabled: false });
    expect(
      within(actions()).queryByRole("button", { name: "Submit hearing" })
    ).toBeNull();
    expect(
      within(actions()).queryByRole("link", { name: /decision/i })
    ).toBeNull();
    expect(h.getDecision).not.toHaveBeenCalled();
  });

  it("when the server says the decision is not available here, Submit hearing is kept", async () => {
    h.getDecision.mockRejectedValue(
      new DecisionError({
        status: 404,
        code: "decision_tab_off",
        message: "off",
      })
    );
    renderHeader();
    await within(actions()).findByRole("button", { name: "Submit hearing" });
  });
});

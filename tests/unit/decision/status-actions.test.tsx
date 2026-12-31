import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-542 (AC 4.2.1, 4.3.1 to 4.3.4, S-5.3, S-5.4), DA-13 (decision-14): the rail's Mark as ready,
// Mark as issued and Make a new version, on the real provider and the real Decision tab. The client is
// replaced by calls the test answers.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  createDecision: vi.fn(),
  setDecisionStatus: vi.fn(),
  listVersions: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  createDecision: h.createDecision,
  setDecisionStatus: h.setDecisionStatus,
  listVersions: h.listVersions,
  previewDecision: vi.fn(),
  fetchDecisionFile: vi.fn(),
}));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => ({
    hearingId: "hearing-1",
    record: { template: { id: "t-1" } },
  }),
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/hearing/x/decision",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import { DecisionStateProvider } from "@/components/workspace/decision/use-decision-state";
import { DecisionError } from "@/lib/decision/errors";
import { ISSUED_DONE_TEXT } from "@/lib/decision/status-actions";
import type { DecisionDocument } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = "hearing-1";
const NO_LONGER_READY =
  "No longer ready: something changed. Check it and mark it ready again.";

const draft = (over: Partial<DecisionDocument> = {}): DecisionDocument => ({
  ...completeDocument(),
  state: "draft",
  version: 2,
  saved_at: "2026-12-15T10:42:00Z",
  ...over,
});
const ready = (over: Partial<DecisionDocument> = {}): DecisionDocument =>
  draft({ state: "ready", version: 3, ...over });
const refusal = (
  status: number,
  code: string,
  extra: Partial<ConstructorParameters<typeof DecisionError>[0]> = {}
) => new DecisionError({ status, code, message: `refused: ${code}`, ...extra });

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

async function open(first: DecisionDocument) {
  h.getDecision.mockResolvedValue(first);
  const view = render(
    <DecisionStateProvider enabled hearingId={HEARING} templateId="t-1">
      <DecisionTab subject="hearing" />
    </DecisionStateProvider>
  );
  await screen.findByRole("heading", {
    name: /to finish|Ready to issue|Issued/,
  });
  return view;
}

const railButton = (name: RegExp | string) =>
  screen.getByRole("button", { name });

beforeEach(() => {
  for (const mock of [
    h.getDecision,
    h.createDecision,
    h.setDecisionStatus,
    h.listVersions,
    h.toast.success,
    h.toast.error,
  ]) {
    mock.mockReset();
  }
  h.listVersions.mockRejectedValue(new Error("not set up for this test"));
});

/** The versions list answering with the newest version's number (its token is not one). */
function newestVersionIs(number: number) {
  h.listVersions.mockResolvedValue({
    versions: [
      {
        number,
        created_at: "2026-12-16T09:00:00Z",
        who: "Judge Ash",
        summary: [],
        current: true,
        locked: false,
      },
    ],
    nextBefore: null,
  });
}
afterEach(() => setVisibility("visible"));

describe("a draft (state none or draft)", () => {
  it("offers Mark as ready to issue, not disabled and not primary while things are left", async () => {
    await open(incompleteDocument());
    const button = railButton("Mark as ready to issue");
    expect(button).not.toHaveAttribute("disabled");
    expect(button).not.toHaveAttribute("aria-disabled");
    expect(button.className).not.toMatch(/\bbg-primary\b/);
    expect(button.className).toMatch(/\bw-full\b/);
  });

  it("makes it the primary button when nothing is left", async () => {
    await open(draft());
    expect(railButton("Mark as ready to issue").className).toMatch(
      /\bbg-primary\b/
    );
  });

  it("with gaps shows the error summary, focuses it, and calls nothing (S-5.3)", async () => {
    const user = userEvent.setup();
    await open(incompleteDocument());
    expect(screen.queryByText("There's a problem")).toBeNull();
    await user.click(railButton("Mark as ready to issue"));
    await waitFor(() =>
      expect(document.getElementById("err-sum")).not.toBeNull()
    );
    const box = document.getElementById("err-sum");
    expect(box).not.toBeNull();
    expect(box).toHaveTextContent("There's a problem");
    expect(box).toHaveFocus();
    // Three things listed, each a link.
    expect(within(box as HTMLElement).getAllByRole("link")).toHaveLength(3);
    expect(h.createDecision).not.toHaveBeenCalled();
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("a second press with gaps focuses the summary again", async () => {
    const user = userEvent.setup();
    await open(incompleteDocument());
    await user.click(railButton("Mark as ready to issue"));
    const link = within(
      document.getElementById("err-sum") as HTMLElement
    ).getAllByRole("link")[0];
    link.focus();
    await user.click(railButton("Mark as ready to issue"));
    expect(document.getElementById("err-sum")).toHaveFocus();
  });

  it("without gaps and nothing stored makes the draft, then marks it ready, in that order", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    h.createDecision.mockImplementation(async () => {
      calls.push("create");
      return draft({ version: 1 });
    });
    h.setDecisionStatus.mockImplementation(async (_h, to, version) => {
      calls.push(`status:${to}:${version}`);
      return ready({ version: 2 });
    });
    await open(completeDocument()); // state none
    await user.click(railButton("Mark as ready to issue"));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Mark as issued" })
      ).toBeTruthy()
    );
    expect(calls).toEqual(["create", "status:ready:1"]);
    expect(h.setDecisionStatus).toHaveBeenCalledWith(HEARING, "ready", 1);
    // The toast and the page say the same thing (D24).
    const said = "Ready to issue. Download it for signing, or send it on.";
    expect(h.toast.success).toHaveBeenCalledWith(said);
    expect(
      document.querySelector('[data-slot="decision-status-text"]')
    ).toHaveTextContent(said);
    expect(
      screen.getByText(
        "Download it for signing, or send it on. Mark it as issued once it has gone out."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Ready to issue" })
    ).toBeTruthy();
  });

  it("with a stored draft it marks ready without making one again", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockResolvedValue(ready());
    await open(draft());
    await user.click(railButton("Mark as ready to issue"));
    await screen.findByRole("button", { name: "Mark as issued" });
    expect(h.createDecision).not.toHaveBeenCalled();
    expect(h.setDecisionStatus).toHaveBeenCalledWith(HEARING, "ready", 2);
  });

  it("keeps focus on the same button while its words change", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockResolvedValue(ready());
    await open(draft());
    const button = railButton("Mark as ready to issue");
    await user.click(button);
    await screen.findByRole("button", { name: "Mark as issued" });
    expect(screen.getByRole("button", { name: "Mark as issued" })).toBe(button);
    expect(button).toHaveFocus();
  });

  it("a 409 decision_not_ready shows the error summary from the gaps in the response", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockRejectedValue(
      refusal(409, "decision_not_ready", { document: incompleteDocument() })
    );
    await open(draft()); // the page thought it was complete
    await user.click(railButton("Mark as ready to issue"));
    await waitFor(() =>
      expect(document.getElementById("err-sum")).not.toBeNull()
    );
    expect(document.getElementById("err-sum")).toHaveFocus();
    expect(
      screen.getByRole("heading", { name: "3 things to finish" })
    ).toBeTruthy();
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toBeNull();
  });

  it("another failure is a persistent alert with the error reference, and the button still works", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus
      .mockRejectedValueOnce(refusal(500, "unknown", { requestId: "req-77" }))
      .mockResolvedValueOnce(ready());
    await open(draft());
    await user.click(railButton("Mark as ready to issue"));
    const alert = await waitFor(() => {
      const el = document.querySelector('[data-slot="decision-action-failed"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(alert).toHaveTextContent(
      "The decision couldn't be marked as ready to issue. Try again."
    );
    expect(alert).toHaveTextContent("Reference req-77");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(h.toast.error).not.toHaveBeenCalled();
    await user.click(railButton("Mark as ready to issue"));
    await screen.findByRole("button", { name: "Mark as issued" });
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toBeNull();
  });

  it("the error summary does not come back by itself after every gap was fixed elsewhere", async () => {
    const user = userEvent.setup();
    await open(incompleteDocument());
    await user.click(railButton("Mark as ready to issue"));
    await waitFor(() =>
      expect(document.getElementById("err-sum")).not.toBeNull()
    );
    // Details is fixed in another tab: the next read has no gaps, so the summary goes.
    h.getDecision.mockResolvedValue(draft({ version: 3 }));
    setVisibility("hidden");
    setVisibility("visible");
    await waitFor(() => expect(document.getElementById("err-sum")).toBeNull());
    // A later change brings the gaps back: the summary is not opened without a press, nor focused.
    h.getDecision.mockResolvedValue({ ...incompleteDocument(), version: 4 });
    setVisibility("hidden");
    setVisibility("visible");
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="decision-rail"]')
      ).toHaveTextContent(/things to finish/)
    );
    expect(document.getElementById("err-sum")).toBeNull();
  });

  it("a stale version (409 decision_changed) takes the server's document and says so", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockRejectedValue(
      refusal(409, "decision_changed", { document: draft({ version: 9 }) })
    );
    await open(draft());
    await user.click(railButton("Mark as ready to issue"));
    const alert = await waitFor(() => {
      const el = document.querySelector('[data-slot="decision-action-failed"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(alert).toHaveTextContent("This decision was changed somewhere else");
  });

  it("a second press while it is working does nothing", async () => {
    const user = userEvent.setup();
    let release!: (doc: DecisionDocument) => void;
    h.setDecisionStatus.mockReturnValue(new Promise((r) => (release = r)));
    await open(draft());
    const button = railButton("Mark as ready to issue");
    await user.click(button);
    await screen.findByRole("button", { name: "Marking as ready…" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await user.click(button);
    expect(h.setDecisionStatus).toHaveBeenCalledTimes(1);
    await act(async () => release(ready()));
    await screen.findByRole("button", { name: "Mark as issued" });
  });
});

describe("a ready decision", () => {
  it("says what to do and offers a primary Mark as issued", async () => {
    await open(ready());
    expect(
      screen.getByText(
        "Download it for signing, or send it on. Mark it as issued once it has gone out."
      )
    ).toBeTruthy();
    const button = railButton("Mark as issued");
    expect(button.className).toMatch(/\bbg-primary\b/);
    expect(button.className).toMatch(/\bw-full\b/);
  });

  it("Mark as issued needs no confirm, tells the server, toasts and says it on the page", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockResolvedValue(issuedDocument());
    await open(ready());
    await user.click(railButton("Mark as issued"));
    await screen.findByRole("button", { name: "Make a new version" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(h.setDecisionStatus).toHaveBeenCalledWith(HEARING, "issued", 3);
    expect(h.toast.success).toHaveBeenCalledWith("Marked as issued");
    expect(
      document.querySelector('[data-slot="decision-status-text"]')
    ).toHaveTextContent("Marked as issued");
    // The checklist heading and the rail now say Issued.
    expect(screen.getByRole("heading", { name: "Issued" })).toBeTruthy();
  });

  it("a ready decision that is edited reads back as draft, and says so once (DA-13)", async () => {
    await open(ready());
    expect(
      document.querySelector('[data-slot="decision-status-text"]')
    ).toHaveTextContent("");
    h.getDecision.mockResolvedValue(draft({ version: 4 }));
    setVisibility("hidden");
    setVisibility("visible");
    await screen.findByRole("button", { name: "Mark as ready to issue" });
    const status = document.querySelector('[data-slot="decision-status-text"]');
    expect(status).toHaveTextContent(NO_LONGER_READY);
    expect(status?.getAttribute("role")).toBe("status");
    // It is said once: the same state read again says nothing more and does not repeat it.
    setVisibility("hidden");
    setVisibility("visible");
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(3));
    expect(screen.getAllByText(NO_LONGER_READY)).toHaveLength(1);
  });

  it("an issue refused because it is no longer ready says so through the status line, not a second alert", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockRejectedValue(
      refusal(409, "decision_not_ready", { document: draft({ version: 4 }) })
    );
    await open(ready());
    await user.click(railButton("Mark as issued"));
    await screen.findByRole("button", { name: "Mark as ready to issue" });
    expect(
      document.querySelector('[data-slot="decision-status-text"]')
    ).toHaveTextContent(NO_LONGER_READY);
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toBeNull();
  });

  it("an issue refused for a missing template file says so in plain words", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockRejectedValue(
      refusal(409, "template_file_missing")
    );
    await open(ready());
    await user.click(railButton("Mark as issued"));
    const alert = await waitFor(() => {
      const el = document.querySelector('[data-slot="decision-action-failed"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(alert).toHaveTextContent(
      "The Word file this decision was made from can't be found"
    );
  });
});

describe("an issued decision", () => {
  it("has the Issued heading, a secondary Make a new version, and nothing else to press in the rail", async () => {
    await open(issuedDocument());
    expect(screen.getByRole("heading", { name: "Issued" })).toBeTruthy();
    const button = railButton("Make a new version");
    expect(button.className).not.toMatch(/\bbg-primary\b/);
    expect(screen.queryByRole("button", { name: /Mark as/ })).toBeNull();
    expect(screen.queryByText("There's a problem")).toBeNull();
  });

  it("has no edit affordance anywhere: every box is a read only textbox and the checklist offers no Add, Change or Dictate", async () => {
    await open(issuedDocument());
    const boxes = [...document.querySelectorAll("[role=textbox]")];
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(box).toHaveAttribute("contenteditable", "false");
      expect(box).toHaveAttribute("aria-readonly", "true");
    }
    expect(screen.queryByRole("button", { name: /^(Add|Change) / })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Dictate / })).toBeNull();
  });

  it("opens a named dialog that keeps the issued version, and Keep it issued changes nothing", async () => {
    const user = userEvent.setup();
    await open(issuedDocument());
    const opener = railButton("Make a new version");
    await user.click(opener);
    const dialog = await screen.findByRole("alertdialog", {
      name: "Make a new version?",
    });
    expect(dialog).toHaveTextContent(
      "The issued decision is kept. You'll edit a new draft copy of it."
    );
    // The safe choice is first and has focus.
    const keep = within(dialog).getByRole("button", { name: "Keep it issued" });
    expect(keep).toHaveFocus();
    await user.click(keep);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(opener).toHaveFocus();
  });

  it("opens without a failure left by an earlier action (a refused issue that left it issued)", async () => {
    const user = userEvent.setup();
    // The page believes it is ready; the server says it was issued somewhere else.
    h.setDecisionStatus.mockRejectedValue(
      refusal(409, "decision_changed", { document: issuedDocument() })
    );
    await open(ready());
    await user.click(railButton("Mark as issued"));
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="decision-action-failed"]')
      ).not.toBeNull()
    );
    await user.click(
      await screen.findByRole("button", { name: "Make a new version" })
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Make a new version?",
    });
    expect(dialog).not.toHaveTextContent("changed somewhere else");
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toBeNull();
  });

  it("Escape closes the dialog and changes nothing", async () => {
    const user = userEvent.setup();
    await open(issuedDocument());
    await user.click(railButton("Make a new version"));
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
  });

  it("Make a new version reopens, focuses the saved line, and says which version it saved", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockResolvedValue(
      draft({ version: 5, saved_at: "2026-12-16T09:00:00Z" })
    );
    newestVersionIs(3); // the version's number, from the list: not the token (5)
    await open(issuedDocument());
    await user.click(railButton("Make a new version"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Make a new version" })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // `draft` from `issued` is reopen, against the issued document's version.
    expect(h.setDecisionStatus).toHaveBeenCalledWith(HEARING, "draft", 4);
    const said = "New draft made from the issued decision. Saved as version 3.";
    expect(h.toast.success).toHaveBeenCalledWith(said);
    expect(
      document.querySelector('[data-slot="decision-status-text"]')
    ).toHaveTextContent(said);
    await waitFor(() =>
      expect(document.getElementById("decision-saved-line")).toHaveFocus()
    );
    expect(document.getElementById("decision-saved-line")).toHaveTextContent(
      "draft, saved"
    );
    // The reopen is not "No longer ready".
    expect(screen.queryByText(NO_LONGER_READY)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Mark as ready to issue" })
    ).toBeTruthy();
  });

  it("a failure stays in the dialog, with the reference, and nothing is lost", async () => {
    const user = userEvent.setup();
    h.setDecisionStatus.mockRejectedValue(
      refusal(500, "unknown", { requestId: "req-9" })
    );
    await open(issuedDocument());
    await user.click(railButton("Make a new version"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Make a new version" })
    );
    const failed = await within(dialog).findByRole("alert");
    expect(failed).toHaveTextContent(
      "The new version couldn't be made. Try again."
    );
    expect(failed).toHaveTextContent("Reference req-9");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});

describe("every state", () => {
  it.each([
    [
      "none with gaps",
      () => ({ ...incompleteDocument(), state: "none" as const }),
    ],
    ["none complete", () => completeDocument()],
    [
      "draft with gaps",
      () => ({ ...incompleteDocument(), state: "draft" as const, version: 1 }),
    ],
    ["draft complete", () => draft()],
    ["ready", () => ready()],
    ["issued", () => issuedDocument()],
  ])("%s: no button in the rail is disabled, and none is a disabled primary", async (_name, make) => {
    await open(make());
    const rail = document.querySelector(
      '[data-slot="decision-status-actions"]'
    ) as HTMLElement;
    expect(rail).not.toBeNull();
    for (const button of within(rail).getAllByRole("button")) {
      expect(button).not.toHaveAttribute("disabled");
      expect(button).not.toHaveAttribute("aria-disabled");
    }
  });

  it.each([
    [
      "draft with gaps",
      () => ({ ...incompleteDocument(), state: "draft" as const, version: 1 }),
    ],
    ["ready", () => ready()],
    ["issued", () => issuedDocument()],
  ])("%s has no axe violations in the rail", async (_name, make) => {
    const view = await open(make());
    const rail = view.container.querySelector(
      '[data-slot="decision-rail"]'
    ) as HTMLElement;
    const violations = await scanWithAxe(rail);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

describe("no answer from a status change (DIAAT-542)", () => {
  const timeout = () => refusal(0, "timeout");
  const failedAlert = () =>
    waitFor(() => {
      const el = document.querySelector('[data-slot="decision-action-failed"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });

  it("reads the decision again and, when it was marked ready, says so as for an answer", async () => {
    const user = userEvent.setup();
    await open(draft());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    h.getDecision.mockResolvedValue(ready());
    await user.click(railButton("Mark as ready to issue"));
    await screen.findByRole("button", { name: "Mark as issued" });
    expect(h.toast.success).toHaveBeenCalledWith(
      expect.stringMatching(/ready to issue/i)
    );
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toBeNull();
  });

  it("after a gateway 504, reads the decision again and, when it was issued, says Marked as issued", async () => {
    const user = userEvent.setup();
    await open(ready());
    h.setDecisionStatus.mockRejectedValueOnce(refusal(504, "unknown"));
    h.getDecision.mockResolvedValue(issuedDocument());
    await user.click(railButton("Mark as issued"));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Marked as issued")
    );
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toBeNull();
  });

  it("never says nothing was changed when the decision read back isn't issued yet: it may still commit", async () => {
    const user = userEvent.setup();
    await open(ready());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    h.getDecision.mockResolvedValue(ready());
    await user.click(railButton("Mark as issued"));
    const alert = await failedAlert();
    expect(alert).toHaveTextContent(
      "The decision couldn't be reached, so we can't tell yet if it was marked as issued. Reload the page to check before trying again."
    );
    expect(alert).not.toHaveTextContent("Nothing was changed");
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("reads the decision again after a new version gets no answer, and says the new version when it was made", async () => {
    const user = userEvent.setup();
    await open(issuedDocument());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    const reopened = draft({ version: issuedDocument().version + 1 });
    h.getDecision.mockResolvedValue(reopened);
    newestVersionIs(7);
    await user.click(railButton("Make a new version"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Make a new version" })
    );
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(h.toast.success.mock.calls[0][0]).toBe(
      "New draft made from the issued decision. Saved as version 7."
    );
  });

  it("says it was issued when the page saw it issued before the request gave up, even if the recovery read fails", async () => {
    const user = userEvent.setup();
    await open(ready());
    let giveUp: (error: unknown) => void = () => undefined;
    h.setDecisionStatus.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          giveUp = reject;
        })
    );
    await user.click(railButton("Mark as issued"));
    await waitFor(() => expect(h.setDecisionStatus).toHaveBeenCalled());
    // While the request is out, the tab comes back into view and the page reads it issued.
    h.getDecision.mockResolvedValueOnce(issuedDocument());
    act(() => setVisibility("visible"));
    await screen.findByRole("heading", { name: /Issued/ });
    // Then the request gives up, and the recovery read cannot reach the decision.
    h.getDecision.mockRejectedValue(timeout());
    await act(async () => giveUp(timeout()));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(ISSUED_DONE_TEXT)
    );
    expect(
      screen.queryByText(/we can't tell yet if it was marked as issued/)
    ).toBeNull();
  });

  it("says a new version was made when the decision was reopened and issued again elsewhere meanwhile", async () => {
    const user = userEvent.setup();
    await open(issuedDocument());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    // Another window marked the reopened draft ready and issued it again: issued, with a later token.
    const reissued = {
      ...issuedDocument(),
      version: issuedDocument().version + 3,
    };
    h.getDecision.mockResolvedValue(reissued);
    newestVersionIs(4);
    await user.click(railButton("Make a new version"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Make a new version" })
    );
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(h.toast.success.mock.calls[0][0]).toBe(
      "New draft made from the issued decision. Saved as version 4."
    );
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it("keeps a newer document that arrived while it read again, and judges the outcome from it", async () => {
    const user = userEvent.setup();
    await open(ready());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    let answerStale: (document: DecisionDocument) => void = () => {
      // set when the recovery read starts
    };
    h.getDecision
      .mockImplementationOnce(
        () =>
          new Promise<DecisionDocument>((resolve) => {
            answerStale = resolve;
          })
      )
      .mockResolvedValue(issuedDocument());
    await user.click(railButton("Mark as issued"));
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(2));
    // The tab comes back into view: the loader reads the decision, issued now.
    act(() => setVisibility("visible"));
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(3));
    await screen.findByRole("heading", { name: /Issued/ });
    // The recovery read answers late with what was there before the issue.
    await act(async () => answerStale(ready()));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Marked as issued")
    );
    expect(screen.getByRole("heading", { name: /Issued/ })).toBeTruthy();
  });

  it("uses the newer of two late answers, whichever came last: an older page read can't hide a confirmed issue", async () => {
    const user = userEvent.setup();
    await open(ready());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    let answerRecovery: (document: DecisionDocument) => void = () => {
      // set when the recovery read starts
    };
    let answerPageRead: (document: DecisionDocument) => void = () => {
      // set when the page's own read starts
    };
    h.getDecision
      .mockImplementationOnce(
        () =>
          new Promise<DecisionDocument>((resolve) => {
            answerRecovery = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<DecisionDocument>((resolve) => {
            answerPageRead = resolve;
          })
      )
      .mockResolvedValue(issuedDocument());
    await user.click(railButton("Mark as issued"));
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(2));
    act(() => setVisibility("visible"));
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(3));
    // The page's read started before the issue committed: it answers first, with ready (version 3).
    await act(async () => answerPageRead(ready()));
    // The recovery read answers after it, with the issue (version 4).
    await act(async () => answerRecovery(issuedDocument()));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Marked as issued")
    );
    expect(screen.getByRole("heading", { name: /Issued/ })).toBeTruthy();
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toBeNull();
  });

  it("reads once more after taking its answer, so a newer page read it dropped isn't lost", async () => {
    const user = userEvent.setup();
    await open(draft());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    let answerRecovery: (document: DecisionDocument) => void = () => {
      // set when the recovery read starts
    };
    let answerPageRead: (document: DecisionDocument) => void = () => {
      // set when the page's own read starts
    };
    h.getDecision
      .mockImplementationOnce(
        () =>
          new Promise<DecisionDocument>((resolve) => {
            answerRecovery = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<DecisionDocument>((resolve) => {
            answerPageRead = resolve;
          })
      )
      .mockResolvedValue(issuedDocument());
    await user.click(railButton("Mark as ready to issue"));
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(2));
    act(() => setVisibility("visible"));
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(3));
    // The recovery read answers first, with ready; another tab then issues it, and the page's read,
    // already out, answers with the issue.
    await act(async () => answerRecovery(ready()));
    await act(async () => answerPageRead(issuedDocument()));
    await screen.findByRole("heading", { name: /Issued/ });
  });

  it("when its own read fails, still says done if a newer document arrived meanwhile", async () => {
    const user = userEvent.setup();
    await open(ready());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    let failRecovery: (reason: unknown) => void = () => {
      // set when the recovery read starts
    };
    h.getDecision
      .mockImplementationOnce(
        () =>
          new Promise<DecisionDocument>((_, reject) => {
            failRecovery = reject;
          })
      )
      .mockResolvedValue(issuedDocument());
    await user.click(railButton("Mark as issued"));
    await waitFor(() => expect(h.getDecision).toHaveBeenCalledTimes(2));
    act(() => setVisibility("visible"));
    await screen.findByRole("heading", { name: /Issued/ });
    await act(async () => failRecovery(timeout()));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Marked as issued")
    );
  });

  it("counts ready as done when another tab has issued it since", async () => {
    const user = userEvent.setup();
    await open(draft());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    h.getDecision.mockResolvedValue(issuedDocument());
    await user.click(railButton("Mark as ready to issue"));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        expect.stringMatching(/ready to issue/i)
      )
    );
  });

  it("counts a new version as made when the decision has moved on to ready since", async () => {
    const user = userEvent.setup();
    await open(issuedDocument());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    h.getDecision.mockResolvedValue(ready({ version: 6 }));
    await user.click(railButton("Make a new version"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Make a new version" })
    );
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  });

  it("an API 500 rolled back, so it is said as a failure without reading again", async () => {
    const user = userEvent.setup();
    await open(ready());
    h.getDecision.mockClear();
    h.setDecisionStatus.mockRejectedValueOnce(refusal(500, "unknown"));
    await user.click(railButton("Mark as issued"));
    expect(await failedAlert()).toHaveTextContent(
      "The decision couldn't be marked as issued. Try again."
    );
    expect(h.getDecision).not.toHaveBeenCalled();
  });

  it("never says nothing was changed when the decision can't be read back either", async () => {
    const user = userEvent.setup();
    await open(ready());
    h.setDecisionStatus.mockRejectedValueOnce(timeout());
    h.getDecision.mockRejectedValue(timeout());
    await user.click(railButton("Mark as issued"));
    const alert = await failedAlert();
    expect(alert).toHaveTextContent(
      "The decision couldn't be reached, so we can't tell yet if it was marked as issued. Reload the page to check before trying again."
    );
    expect(alert).not.toHaveTextContent("Nothing was changed");
  });
});

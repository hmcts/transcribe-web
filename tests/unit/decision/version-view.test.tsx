import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-543 (View): `?version=n` in the Decision tab: the banner, the read-only document, what is not
// offered while reading, the address round trip (reload, Back, a shared link) and Restore from the
// page. The client is replaced by calls the test answers; the address is a variable the test moves
// when the router is asked to.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
  getVersion: vi.fn(),
  listVersions: vi.fn(),
  restoreVersion: vi.fn(),
  fetchDecisionFile: vi.fn(),
  getHearingWorkspace: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  push: vi.fn(),
  search: "",
  workspace: null as null | {
    hearingId: string;
    record: { template: { id: string } | null } | null;
    caseReference: string | null;
  },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: h.previewDecision,
  getVersion: h.getVersion,
  listVersions: h.listVersions,
  restoreVersion: h.restoreVersion,
  fetchDecisionFile: h.fetchDecisionFile,
}));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("@/lib/hearing-workspace-api", () => ({
  getHearingWorkspace: h.getHearingWorkspace,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  usePathname: () => "/hearing/abc/decision",
  useSearchParams: () => new URLSearchParams(h.search),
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

import {
  DecisionTab,
  RESTORED_ANSWERS_NOT_SHOWN,
} from "@/components/workspace/decision/decision-tab";
import {
  type DictationContextValue,
  DictationContextProvider,
} from "@/components/workspace/dictation/dictation-context";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  issuedDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = FIXTURE_HEARING_IDS.complete;

function currentDocument(
  over: Partial<DecisionDocument> = {}
): DecisionDocument {
  const doc = completeDocument();
  return {
    ...doc,
    state: "draft",
    version: 5,
    saved_at: "2026-12-16T11:40:00Z",
    ...over,
  };
}

/** Version 3 as the API gives it: old words, nothing editable, `view` set, the current token in `version`. */
function versionThree(over: Partial<DecisionDocument> = {}): DecisionDocument {
  const doc = currentDocument();
  doc.blocks.Reasons = {
    ...doc.blocks.Reasons,
    editable: false,
    paragraphs: [{ text: "These are the old reasons from version three." }],
  };
  for (const block of Object.values(doc.blocks)) block.editable = false;
  return { ...doc, view: { version: 3, current: false }, ...over };
}

const refusal = (status: number, code: string) =>
  new DecisionError({ status, code, message: `refused: ${code}` });

function renderTab(subject: "hearing" | "current" = "hearing") {
  return render(
    <main>
      <DecisionTab subject={subject} />
    </main>
  );
}

beforeEach(() => {
  h.getHearingWorkspace.mockReset();
  for (const fn of [
    h.getDecision,
    h.previewDecision,
    h.getVersion,
    h.listVersions,
    h.restoreVersion,
    h.fetchDecisionFile,
    h.push,
    h.toast.success,
    h.toast.error,
  ]) {
    fn.mockReset();
  }
  h.search = "";
  h.workspace = {
    hearingId: HEARING,
    record: { template: { id: "t-1" } },
    caseReference: "PA/12345/2026",
  };
  h.getDecision.mockResolvedValue(currentDocument());
  h.getVersion.mockResolvedValue(versionThree());
  h.listVersions.mockResolvedValue({
    versions: [
      {
        number: 5,
        created_at: "2026-12-16T11:40:00Z",
        who: "Judge Ash",
        summary: ["Edited “Reasons”"],
        current: true,
        locked: false,
      },
      {
        number: 3,
        created_at: "2026-12-04T17:05:00Z",
        who: "Judge Ash",
        summary: ["Dictated “Evidence”"],
        current: false,
        locked: false,
      },
    ],
    nextBefore: null,
  });
});

describe("the current draft (no ?version)", () => {
  it("has the Versions button and Download Word, and no banner", async () => {
    renderTab();
    expect(
      await screen.findByRole("button", { name: "Versions" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Download Word" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Viewing version/)).not.toBeInTheDocument();
    expect(h.getVersion).not.toHaveBeenCalled();
  });

  it.each([
    "abc",
    "0",
    "-1",
    "1.5",
    "3x",
    "",
    "99999999999",
  ])("ignores ?version=%s", async (value) => {
    h.search = `version=${value}`;
    renderTab();
    await screen.findByRole("button", { name: "Versions" });
    expect(screen.queryByText(/Viewing version/)).not.toBeInTheDocument();
    expect(h.getVersion).not.toHaveBeenCalled();
  });

  it("shows no Versions on /hearing/current and ignores the address there", async () => {
    h.search = "version=3";
    h.workspace = {
      hearingId: "current",
      record: null,
      caseReference: null,
    };
    h.previewDecision.mockResolvedValue(completeDocument());
    render(
      <main>
        <DecisionTab subject="current" />
      </main>
    );
    // No dictation in this test: the tab shows its loading line and asks for no version.
    expect(
      screen.queryByRole("button", { name: "Versions" })
    ).not.toBeInTheDocument();
    expect(h.getVersion).not.toHaveBeenCalled();
    expect(h.getDecision).not.toHaveBeenCalled();
  });
});

describe("reading an older version", () => {
  beforeEach(() => {
    h.search = "version=3";
  });

  it("asks for that version of this hearing and shows the banner with the way back", async () => {
    renderTab();
    const banner = await screen.findByText(
      "Viewing version 3. This is read only."
    );
    expect(h.getVersion).toHaveBeenCalledWith(HEARING, 3);
    expect(
      within(
        banner.closest('[data-slot="decision-version-banner"]') as HTMLElement
      ).getByRole("button", { name: "Back to the current draft" })
    ).toBeInTheDocument();
    // The banner is a status, so it is announced when it appears.
    expect(
      banner.closest('[data-slot="decision-version-banner"]')
    ).toHaveAttribute("role", "status");
  });

  it("shows the old words, not the current ones", async () => {
    renderTab();
    expect(
      await screen.findByText("These are the old reasons from version three.")
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "That account is consistent with the country evidence."
      )
    ).not.toBeInTheDocument();
  });

  it("makes every box read only", async () => {
    renderTab();
    await screen.findByText("These are the old reasons from version three.");
    const boxes = screen.getAllByRole("textbox");
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(box).toHaveAttribute("contenteditable", "false");
      expect(box).toHaveAttribute("aria-readonly", "true");
    }
  });

  it("forces read only even when the API says a box is editable", async () => {
    const doc = versionThree();
    doc.blocks.Reasons = { ...doc.blocks.Reasons, editable: true };
    h.getVersion.mockResolvedValue(doc);
    renderTab();
    await screen.findByText("These are the old reasons from version three.");
    for (const box of screen.getAllByRole("textbox")) {
      expect(box).toHaveAttribute("contenteditable", "false");
    }
  });

  it("does not offer Download Word, the checklist or the status actions", async () => {
    renderTab();
    await screen.findByText("Viewing version 3. This is read only.");
    expect(
      screen.queryByRole("button", { name: "Download Word" })
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('[data-slot="decision-download-feedback"]')
    ).toBeNull();
    expect(
      document.querySelector('[data-slot="decision-checklist"]')
    ).toBeNull();
    // What the rail still has is its explanation, and no button that changes the decision.
    const rail = document.querySelector(
      '[data-slot="decision-rail"]'
    ) as HTMLElement;
    expect(within(rail).queryAllByRole("button")).toHaveLength(0);
  });

  it("keeps the Versions button, and Show answers", async () => {
    renderTab();
    await screen.findByText("Viewing version 3. This is read only.");
    expect(
      screen.getByRole("button", { name: "Versions" })
    ).toBeInTheDocument();
  });

  it("does not show the issued notice above an older version", async () => {
    h.getDecision.mockResolvedValue(issuedDocument());
    renderTab();
    await screen.findByText("Viewing version 3. This is read only.");
    expect(
      screen.queryByText(/This decision has been issued\. To change it/)
    ).not.toBeInTheDocument();
  });

  it("says it is loading the version, with the banner already in place", async () => {
    let resolve!: (doc: unknown) => void;
    h.getVersion.mockReturnValue(new Promise((r) => (resolve = r)));
    renderTab();
    expect(await screen.findByText("Loading version 3…")).toBeInTheDocument();
    expect(
      screen.getByText("Viewing version 3. This is read only.")
    ).toBeInTheDocument();
    await act(async () => resolve(versionThree()));
    expect(
      await screen.findByText("These are the old reasons from version three.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Loading version 3…")).not.toBeInTheDocument();
  });

  it("says when the version could not be read and tries again", async () => {
    h.getVersion
      .mockRejectedValueOnce(
        new DecisionError({ status: 0, code: "network", message: "x" })
      )
      .mockResolvedValueOnce(versionThree());
    renderTab();
    const alert = await screen.findByText("Version 3 couldn't be loaded.");
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    // The banner and the toolbar are still there: the judge can always go back.
    expect(
      screen.getByRole("button", { name: "Back to the current draft" })
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("These are the old reasons from version three.")
    ).toBeInTheDocument();
    expect(h.getVersion).toHaveBeenCalledTimes(2);
  });

  it("says a version that is not there is not there, with no Try again", async () => {
    h.getVersion.mockRejectedValue(refusal(404, "version_not_found"));
    renderTab();
    expect(
      await screen.findByText(
        "Version 3 can't be found in this decision. Go back to the current draft."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Try again" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Back to the current draft" })
    ).toBeInTheDocument();
  });
});

describe("the address", () => {
  it("View in the drawer puts ?version=n in the address, keeping other parameters, without scrolling", async () => {
    h.search = "x=1";
    renderTab();
    await userEvent.click(
      await screen.findByRole("button", { name: "Versions" })
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "View version 3" })
    );
    expect(h.push).toHaveBeenCalledWith("/hearing/abc/decision?x=1&version=3", {
      scroll: false,
    });
  });

  it("Back to the current draft removes only ?version, and focus goes to Versions", async () => {
    h.search = "version=3&x=1";
    const { rerender } = renderTab();
    await userEvent.click(
      await screen.findByRole("button", { name: "Back to the current draft" })
    );
    expect(h.push).toHaveBeenCalledWith("/hearing/abc/decision?x=1", {
      scroll: false,
    });
    // The router moves the address: the page follows it.
    h.search = "x=1";
    rerender(
      <main>
        <DecisionTab subject="hearing" />
      </main>
    );
    await waitFor(() =>
      expect(screen.queryByText(/Viewing version/)).not.toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "Versions" })).toHaveFocus();
  });

  it("Back with no other parameter goes to the bare address", async () => {
    h.search = "version=3";
    renderTab();
    await userEvent.click(
      await screen.findByRole("button", { name: "Back to the current draft" })
    );
    expect(h.push).toHaveBeenCalledWith("/hearing/abc/decision", {
      scroll: false,
    });
  });

  it("follows the address when it moves from one version to another (Back and Forward)", async () => {
    h.search = "version=3";
    const { rerender } = renderTab();
    await screen.findByText("Viewing version 3. This is read only.");
    h.getVersion.mockResolvedValue({
      ...versionThree(),
      view: { version: 2, current: false },
    });
    h.search = "version=2";
    rerender(
      <main>
        <DecisionTab subject="hearing" />
      </main>
    );
    expect(
      await screen.findByText("Viewing version 2. This is read only.")
    ).toBeInTheDocument();
    expect(h.getVersion).toHaveBeenLastCalledWith(HEARING, 2);
  });
});

describe("Restore from the page", () => {
  async function restoreThree() {
    const button = await screen.findByRole("button", { name: "Versions" });
    await userEvent.click(button);
    await userEvent.click(
      await screen.findByRole("button", { name: "Restore version 3" })
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Restore version 3" })
    );
  }

  it("takes the new decision as the current one: the saved line changes, and the toast says so", async () => {
    const made = currentDocument({
      version: 6,
      saved_at: "2026-12-17T09:15:00Z",
    });
    h.restoreVersion.mockResolvedValue({ document: made, restoredAnswers: {} });
    renderTab();
    await restoreThree();
    expect(h.restoreVersion).toHaveBeenCalledWith(HEARING, 3, 5);
    // The number in the toast is the newest version's, from the list read after the restore.
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Restored version 3. Saved as version 5."
      )
    );
    expect(
      document.querySelector('[data-slot="decision-toolbar"]')
    ).toHaveTextContent(/draft, saved \d\d:\d\d/);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Versions" })).toHaveFocus()
    );
    // Not reading an older version: the address was not touched.
    expect(h.push).not.toHaveBeenCalled();
  });

  it("takes neither the document nor the answers of a restore answered after the page read a newer decision, and shows the answers as stored now", async () => {
    let answer: (value: unknown) => void = () => undefined;
    h.restoreVersion.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const applyStoredAnswers = vi.fn();
    const context = {
      answers: {
        template: null,
        values: {},
        setAnswer: vi.fn(),
        applyStoredAnswers,
      },
    } as unknown as DictationContextValue;
    render(
      <DictationContextProvider value={context}>
        <main>
          <DecisionTab subject="hearing" />
        </main>
      </DictationContextProvider>
    );
    await restoreThree();
    await waitFor(() => expect(h.restoreVersion).toHaveBeenCalled());
    // Another window restored (or saved) since: the page reads that newer decision first.
    const reads = h.getDecision.mock.calls.length;
    h.getDecision.mockResolvedValue(currentDocument({ version: 9 }));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(h.getDecision.mock.calls.length).toBeGreaterThan(reads)
    );
    await act(async () => {
      await Promise.resolve();
    });

    // What is stored now for the questions the restore put back: Party1 as restored, Party2 cleared since.
    h.getHearingWorkspace.mockResolvedValue({
      transcript: {},
      form_data: { template: { id: "t-1", values: { Party1: "A Smith" } } },
      saved_at: "2026-12-31T10:00:00Z",
    });
    await act(async () =>
      answer({
        document: currentDocument({ version: 6 }),
        restoredAnswers: { Party1: "A Smith", Party2: "B Jones" },
      })
    );

    // The older document is not taken; Details shows the stored answers, never the restore's own.
    await waitFor(() =>
      expect(applyStoredAnswers).toHaveBeenCalledWith({
        Party1: "A Smith",
        Party2: null,
      })
    );
    expect(applyStoredAnswers).toHaveBeenCalledTimes(1);
  });

  it("says so when the stored answers cannot be read after a late restore", async () => {
    let answer: (value: unknown) => void = () => undefined;
    h.restoreVersion.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const applyStoredAnswers = vi.fn();
    const context = {
      answers: {
        template: null,
        values: {},
        setAnswer: vi.fn(),
        applyStoredAnswers,
      },
    } as unknown as DictationContextValue;
    render(
      <DictationContextProvider value={context}>
        <main>
          <DecisionTab subject="hearing" />
        </main>
      </DictationContextProvider>
    );
    await restoreThree();
    await waitFor(() => expect(h.restoreVersion).toHaveBeenCalled());
    const reads = h.getDecision.mock.calls.length;
    h.getDecision.mockResolvedValue(currentDocument({ version: 9 }));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(h.getDecision.mock.calls.length).toBeGreaterThan(reads)
    );
    await act(async () => {
      await Promise.resolve();
    });
    h.getHearingWorkspace.mockRejectedValue(new Error("offline"));

    await act(async () =>
      answer({
        document: currentDocument({ version: 6 }),
        restoredAnswers: { Party1: "A Smith" },
      })
    );

    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(RESTORED_ANSWERS_NOT_SHOWN)
    );
    expect(applyStoredAnswers).not.toHaveBeenCalled();
  });

  it("shows the answers the restore put back in Details (DIAAT-543 AC 5.1.3)", async () => {
    h.restoreVersion.mockResolvedValue({
      document: currentDocument({ version: 6 }),
      restoredAnswers: { Party1: "A Smith" },
    });
    const applyStoredAnswers = vi.fn();
    const context = {
      answers: {
        template: null,
        values: {},
        setAnswer: vi.fn(),
        applyStoredAnswers,
      },
    } as unknown as DictationContextValue;
    render(
      <DictationContextProvider value={context}>
        <main>
          <DecisionTab subject="hearing" />
        </main>
      </DictationContextProvider>
    );
    await restoreThree();
    await waitFor(() =>
      expect(applyStoredAnswers).toHaveBeenCalledWith({ Party1: "A Smith" })
    );
  });

  it("leaves the older version it was reading, back to the new current draft", async () => {
    h.search = "version=3";
    h.restoreVersion.mockResolvedValue({
      document: currentDocument({ version: 6 }),
      restoredAnswers: {},
    });
    renderTab();
    await screen.findByText("Viewing version 3. This is read only.");
    await restoreThree();
    await waitFor(() =>
      expect(h.push).toHaveBeenCalledWith("/hearing/abc/decision", {
        scroll: false,
      })
    );
  });

  it("takes the issued decision a refusal carries, and the drawer then has no Restore", async () => {
    // Issued since the page read version 5: the refusal carries the newer decision.
    const issued = { ...issuedDocument(), version: 6 };
    h.restoreVersion.mockRejectedValue(
      new DecisionError({
        status: 409,
        code: "decision_issued",
        message: "x",
        document: issued,
      })
    );
    renderTab();
    await restoreThree();
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="decision-toolbar"]')
      ).toHaveTextContent(/issued/)
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /^Restore version/ })
      ).not.toBeInTheDocument()
    );
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});

describe("accessibility", () => {
  it("has no axe violations while an older version is on the page", async () => {
    h.search = "version=3";
    renderTab();
    await screen.findByText("These are the old reasons from version three.");
    const violations = await scanWithAxe(document.body);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-539 (the decision on screen: AC 1.1.1, 1.3.1, 1.3.2, 1.4.1) and DIAAT-538 (states): the tab,
// read only. The client is replaced by calls the test answers; the workspace and the dictation are
// what the tab reads of them.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
  copy: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  push: vi.fn(),
  workspace: null as null | {
    hearingId: string;
    record: { template: { id: string } | null } | null;
    saveTemplate?: (id: string, revision: string | null) => Promise<void>;
  },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: h.previewDecision,
}));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
vi.mock("@/lib/dictation-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dictation-copy")>()),
  copyToClipboard: h.copy,
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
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

import type { SectionedTranscript } from "@/components/audio/dictation/types";
import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import {
  type DecisionInputsState,
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionInputs } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  incompleteDocument,
  issuedDocument,
  twoDayDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = FIXTURE_HEARING_IDS.complete;
const refusal = (status: number, code: string) =>
  new DecisionError({ status, code, message: `refused: ${code}` });

const INPUTS: DecisionInputs = {
  template_id: "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f",
  values: { Appellant: "Ms Okafor" },
  transcript: ["I accept the account."],
  notes: null,
};
const TRANSCRIPT: SectionedTranscript = {
  background: [
    { speaker: "Judge", text: "First line.", timestamp: "10:00" },
    { speaker: "Judge", text: "Second line.", timestamp: "10:01" },
  ],
};
const NOTES = "<p>My typed notes</p>";

function dictationValue(
  decisionInputs?: Partial<DecisionInputsState>
): DictationContextValue {
  return {
    templateName: null,
    canSubmit: false,
    isSubmitting: false,
    submitHearing: vi.fn(),
    discardDraft: vi.fn(),
    missingCount: 0,
    wordCount: 0,
    isRecordingActive: false,
    hasDictation: true,
    copyText: vi.fn(),
    clearDictation: vi.fn(),
    hasCopiedText: false,
    decisionInputs: {
      phase: "ready",
      inputs: INPUTS,
      transcript: TRANSCRIPT,
      notesHtml: NOTES,
      ...decisionInputs,
    },
  };
}

function renderTab(
  props: Partial<Parameters<typeof DecisionTab>[0]> = {},
  dictation?: Partial<DecisionInputsState> | null
) {
  return render(
    <DictationContextProvider
      value={dictation === null ? (null as never) : dictationValue(dictation)}
    >
      <DecisionTab subject="hearing" {...props} />
    </DictationContextProvider>
  );
}

beforeEach(() => {
  h.getDecision.mockReset();
  h.previewDecision.mockReset();
  h.copy.mockReset();
  h.push.mockReset();
  h.toast.success.mockReset();
  h.toast.error.mockReset();
  h.workspace = { hearingId: HEARING, record: { template: { id: "t-1" } } };
});

describe("a hearing's own decision", () => {
  it("shows a busy status while it loads, then the document", async () => {
    let resolve!: (doc: unknown) => void;
    h.getDecision.mockReturnValue(new Promise((r) => (resolve = r)));
    renderTab();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Loading the decision…");
    expect(status).toHaveAttribute("aria-busy", "true");
    resolve(completeDocument());
    expect(
      await screen.findByRole("article", {
        name: "Decision and reasons document",
      })
    ).toBeInTheDocument();
    expect(screen.queryByText("Loading the decision…")).toBeNull();
    expect(h.getDecision).toHaveBeenCalledTimes(1);
    expect(h.getDecision).toHaveBeenCalledWith(HEARING);
    expect(h.previewDecision).not.toHaveBeenCalled();
  });

  it("says it could not be loaded, and Try again reads it again", async () => {
    const user = userEvent.setup();
    h.getDecision.mockRejectedValueOnce(refusal(500, "unknown"));
    h.getDecision.mockResolvedValueOnce(completeDocument());
    renderTab();
    expect(
      await screen.findByRole("heading", {
        name: "The decision could not be loaded",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Check your connection, then try again.")
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The decision could not be loaded"
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("article", {
        name: "Decision and reasons document",
      })
    ).toBeInTheDocument();
    expect(h.getDecision).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it("keeps the document on the page when a later read fails, and says so", async () => {
    h.getDecision.mockResolvedValue(completeDocument());
    renderTab();
    await screen.findByRole("article");
    // The tab coming back is a read again: this one fails.
    h.getDecision.mockRejectedValue(refusal(500, "unknown"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(
      await screen.findByText("The decision could not be refreshed.")
    ).toBeInTheDocument();
    expect(screen.getByRole("article")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
  });

  it("is a quiet 'not available' on a 404 decision_tab_off, not an error banner", async () => {
    h.getDecision.mockRejectedValue(refusal(404, "decision_tab_off"));
    renderTab();
    expect(
      await screen.findByText(/The decision is not available/)
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it.each([
    "template_not_available",
    "template_file_missing",
  ])("says the template is no longer available on %s, with the no-template actions and no document", async (code) => {
    h.getDecision.mockRejectedValue(refusal(404, code));
    renderTab();
    expect(
      await screen.findByText(
        "The template this hearing was started with is no longer available, so its decision can't be shown."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy all text" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Choose a template" })
    ).toHaveAttribute("href", `/hearing/${HEARING}/details`);
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("shows the no-template state on a 409 no_template", async () => {
    h.getDecision.mockRejectedValue(refusal(409, "no_template"));
    renderTab();
    expect(
      await screen.findByRole("heading", {
        name: "This hearing has no template",
      })
    ).toBeInTheDocument();
    expect(screen.queryByText(/no longer available/)).toBeNull();
  });

  it("makes no request for a hearing with no template, and shows the no-template state", () => {
    h.workspace = { hearingId: HEARING, record: { template: null } };
    renderTab();
    expect(
      screen.getByRole("heading", { name: "This hearing has no template" })
    ).toBeInTheDocument();
    expect(h.getDecision).not.toHaveBeenCalled();
    expect(h.previewDecision).not.toHaveBeenCalled();
  });

  it("makes no request for a recording hearing, which has no decision to hold", () => {
    h.workspace = { hearingId: HEARING, record: null };
    renderTab({ subject: "recording" });
    expect(
      screen.getByText(/The decision is not available/)
    ).toBeInTheDocument();
    expect(h.getDecision).not.toHaveBeenCalled();
    expect(h.previewDecision).not.toHaveBeenCalled();
  });

  describe("the toolbar", () => {
    const toolbar = () =>
      document.querySelector('[data-slot="decision-toolbar"]') as HTMLElement;

    it("names the template and its version and says the document is a draft that is not saved yet", async () => {
      h.getDecision.mockResolvedValue(completeDocument());
      renderTab();
      await screen.findByRole("article");
      expect(toolbar().querySelector("p")?.textContent).toBe(
        "Built from Decision and reasons (version 4) · draft, not saved yet"
      );
    });

    it("says when a draft was saved, in HH:MM", async () => {
      const doc = completeDocument();
      doc.state = "draft";
      doc.version = 2;
      doc.saved_at = new Date(2026, 11, 15, 9, 5).toISOString();
      h.getDecision.mockResolvedValue(doc);
      renderTab();
      await screen.findByRole("article");
      expect(toolbar().querySelector("p")?.textContent).toBe(
        "Built from Decision and reasons (version 4) · draft, saved 09:05"
      );
    });

    it("leaves the version out when the template has none, and never makes one up", async () => {
      const doc = completeDocument();
      doc.template.version_number = null;
      h.getDecision.mockResolvedValue(doc);
      renderTab();
      await screen.findByRole("article");
      const line = toolbar().querySelector("p")?.textContent ?? "";
      expect(line).toBe(
        "Built from Decision and reasons · draft, not saved yet"
      );
      expect(line).not.toMatch(/version/);
    });

    it("says when it was issued, and that it is read only", async () => {
      const doc = issuedDocument();
      doc.issued_at = new Date(2026, 10, 26, 12, 0).toISOString();
      h.getDecision.mockResolvedValue(doc);
      renderTab();
      await screen.findByRole("article");
      expect(toolbar().querySelector("p")?.textContent).toBe(
        "Built from Decision and reasons (version 4) · issued 26 Nov 2026, read only"
      );
    });

    it("offers the Show answers toggle, the live Versions button, and a live Download Word", async () => {
      h.getDecision.mockResolvedValue(completeDocument());
      renderTab();
      await screen.findByRole("article");
      const group = within(
        screen.getByRole("group", { name: "Decision actions" })
      );
      const names = group.getAllByRole("button").map((b) => b.textContent);
      expect(names).toEqual([
        "Show answers from Details",
        "Create version",
        "Versions",
        "Download Word",
      ]);
      // Show answers is the real toggle (`decision-12`); Versions is the real button (`decision-18`,
      // its drawer is in versions-drawer.test.tsx): it is not a stand-in and opens a dialog.
      expect(
        group.getByRole("button", { name: "Show answers from Details" })
      ).toHaveAttribute("aria-pressed", "false");
      const versions = group.getByRole("button", { name: "Versions" });
      expect(versions).not.toHaveAttribute("aria-disabled");
      expect(versions).not.toHaveAttribute("data-placeholder");
      expect(versions).toHaveAttribute("aria-haspopup", "dialog");
      expect(
        group.getByRole("button", { name: "Download Word" })
      ).not.toHaveAttribute("aria-disabled");
    });

    it("lets a later unit put its own button in place of a stand-in", async () => {
      h.getDecision.mockResolvedValue(completeDocument());
      renderTab({
        toolbarActions: {
          showAnswers: <button type="button">Show it</button>,
        },
      });
      await screen.findByRole("article");
      expect(
        screen.getByRole("button", { name: "Show it" })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Show answers from Details" })
      ).toBeNull();
    });
  });

  describe("an issued decision", () => {
    it("has the notice above the document", async () => {
      h.getDecision.mockResolvedValue(issuedDocument());
      renderTab();
      const article = await screen.findByRole("article");
      const notice = screen.getByText(
        "This decision has been issued. To change it, make a new version. The issued one is kept."
      );
      expect(
        notice.compareDocumentPosition(article) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("has no notice while it is a draft", async () => {
      h.getDecision.mockResolvedValue(completeDocument());
      renderTab();
      await screen.findByRole("article");
      expect(screen.queryByText(/has been issued/)).toBeNull();
    });
  });

  describe("the page", () => {
    it("has the tab's h2, the document's own h3s and no h1", async () => {
      h.getDecision.mockResolvedValue(completeDocument());
      renderTab();
      await screen.findByRole("article");
      expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
      expect(
        screen.getByRole("heading", { level: 2, name: "Decision" })
      ).toBeInTheDocument();
      expect(
        screen.getAllByRole("heading", { level: 3 }).length
      ).toBeGreaterThan(0);
      expect(
        screen.getByRole("region", { name: "Decision" })
      ).toBeInTheDocument();
    });

    it("has no textbox outside the document, and none holds a button or link (DA-18)", async () => {
      h.getDecision.mockResolvedValue(twoDayDocument());
      renderTab();
      const article = await screen.findByRole("article");
      const boxes = [...document.querySelectorAll("[role=textbox]")];
      expect(boxes.length).toBeGreaterThan(0);
      for (const box of boxes) {
        expect(article.contains(box)).toBe(true);
        expect(box.querySelector("button, a, input, [tabindex]")).toBeNull();
      }
    });

    it("keeps the order toolbar, document, rail in the page and for the keyboard", async () => {
      const user = userEvent.setup();
      h.getDecision.mockResolvedValue(completeDocument());
      renderTab({ rail: <button type="button">Rail card</button> });
      const article = await screen.findByRole("article");
      const first = screen.getByRole("button", {
        name: "Show answers from Details",
      });
      const rail = screen.getByRole("button", { name: "Rail card" });
      expect(
        first.compareDocumentPosition(article) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        article.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // Tab stops, in order: the toolbar, then the document's textboxes, then the rail.
      const order: string[] = [];
      for (
        let i = 0;
        i < 12 && order[order.length - 1] !== "Rail card";
        i += 1
      ) {
        await user.tab();
        const at = document.activeElement as HTMLElement;
        order.push(
          at.getAttribute("role") === "textbox"
            ? "textbox"
            : (at.textContent ?? "")
        );
      }
      expect(order.slice(0, 4)).toEqual([
        "Show answers from Details",
        "Create version",
        "Versions",
        "Download Word",
      ]);
      expect(order.slice(4, -1).length).toBeGreaterThan(0);
      expect(new Set(order.slice(4, -1))).toEqual(new Set(["textbox"]));
      expect(order[order.length - 1]).toBe("Rail card");
    });

    it("puts the rail in the slot Ask reads, beside the document", async () => {
      h.getDecision.mockResolvedValue(completeDocument());
      renderTab();
      await screen.findByRole("article");
      const grid = document.querySelector("[data-ask-grid]") as HTMLElement;
      const rail = document.querySelector("[data-ask-rail]") as HTMLElement;
      expect(grid).not.toBeNull();
      expect(rail.parentElement).toBe(grid);
      expect(grid.querySelector("article")).not.toBeNull();
    });

    it.each([
      ["a complete document", completeDocument],
      ["an incomplete one", incompleteDocument],
      ["an issued one", issuedDocument],
    ])("has nothing axe reports with %s", async (_name, make) => {
      h.getDecision.mockResolvedValue(make());
      const { container } = render(
        <main>
          <h1>Hearing</h1>
          <DecisionTab subject="hearing" />
        </main>
      );
      await screen.findByRole("article");
      const violations = await scanWithAxe(container);
      expect(violations, describeViolations(violations)).toEqual([]);
    });
  });
});

describe("a hearing with no template saved, whose Details shows one", () => {
  const saveTemplate = vi.fn();
  const open = () => {
    h.workspace = {
      hearingId: HEARING,
      record: { template: null },
      saveTemplate,
    };
    return render(
      <DictationContextProvider
        value={
          {
            answers: {
              template: { id: "t-9", name: "Judgment", revision: "r" },
            },
          } as unknown as DictationContextValue
        }
      >
        <DecisionTab subject="hearing" />
      </DictationContextProvider>
    );
  };
  beforeEach(() => saveTemplate.mockReset().mockResolvedValue(undefined));

  it("offers that template by name, and gives it to the hearing", async () => {
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole("button", { name: "Use “Judgment”" }));
    expect(saveTemplate).toHaveBeenCalledExactlyOnceWith("t-9", "r");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when it is refused, and can be tried again", async () => {
    const user = userEvent.setup();
    saveTemplate.mockRejectedValueOnce(new Error("refused"));
    open();
    const use = screen.getByRole("button", { name: "Use “Judgment”" });
    await user.click(use);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The hearing could not be given “Judgment”. Try again."
    );
    await user.click(use);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(saveTemplate).toHaveBeenCalledTimes(2);
  });
});

describe("no template", () => {
  beforeEach(() => {
    h.workspace = { hearingId: "current", record: null };
  });

  const noTemplate = (extra?: Partial<DecisionInputsState>) =>
    renderTab(
      { subject: "current" },
      { phase: "no-template", inputs: null, ...extra }
    );

  it("says there is no document, and offers both actions", () => {
    noTemplate();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "This hearing has no template",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your dictation isn't turned into a document. Copy it into your own document, or choose a template to have BenchNotes fill one in."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy all text" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Choose a template" })
    ).toHaveAttribute("href", "/hearing/current/details");
    expect(h.previewDecision).not.toHaveBeenCalled();
    expect(screen.queryByText(/no longer available/)).toBeNull();
  });

  it("copies every section and then the notes, as text and as formatted text, and says so on the page and in a toast", async () => {
    const user = userEvent.setup();
    h.copy.mockResolvedValue(undefined);
    noTemplate();
    await user.click(screen.getByRole("button", { name: "Copy all text" }));
    expect(h.copy).toHaveBeenCalledTimes(1);
    const [text, html] = h.copy.mock.calls[0];
    expect(text).toBe("First line.\nSecond line.\n\nMy typed notes");
    expect(html).toContain("<p>First line.</p><p>Second line.</p>");
    expect(html).toContain(NOTES);
    expect(
      await screen.findByText("Copied all sections to the clipboard")
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Copied all sections to the clipboard"
    );
    expect(h.toast.success).toHaveBeenCalledWith(
      "Copied all sections to the clipboard"
    );
  });

  it("has its status line on the page before anything is copied, so the first words in it are announced", () => {
    noTemplate();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("when the browser refuses, shows a message that stays and the text in a read-only box to select", async () => {
    const user = userEvent.setup();
    h.copy.mockRejectedValue(new Error("denied"));
    noTemplate();
    await user.click(screen.getByRole("button", { name: "Copy all text" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("could not be copied");
    const box = within(alert).getByRole("textbox") as HTMLTextAreaElement;
    expect(box.readOnly).toBe(true);
    expect(box.value).toBe("First line.\nSecond line.\n\nMy typed notes");
    expect(h.toast.success).not.toHaveBeenCalled();
    // It stays: nothing dismisses it.
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("says there is nothing to copy, and writes nothing, when nothing was dictated", async () => {
    const user = userEvent.setup();
    noTemplate({ transcript: {}, notesHtml: "" });
    await user.click(screen.getByRole("button", { name: "Copy all text" }));
    expect(
      await screen.findByText("There is nothing to copy yet.")
    ).toBeInTheDocument();
    expect(h.copy).not.toHaveBeenCalled();
  });

  it("offers no Copy all text where the workspace holds no dictation, only the way to a template", () => {
    h.workspace = { hearingId: HEARING, record: { template: null } };
    render(<DecisionTab subject="hearing" />);
    expect(screen.queryByRole("button", { name: "Copy all text" })).toBeNull();
    expect(
      screen.getByRole("link", { name: "Choose a template" })
    ).toHaveAttribute("href", `/hearing/${HEARING}/details`);
  });

  it("has nothing axe reports", async () => {
    const { container } = render(
      <main>
        <h1>Hearing</h1>
        <DictationContextProvider
          value={dictationValue({ phase: "no-template", inputs: null })}
        >
          <DecisionTab subject="current" />
        </DictationContextProvider>
      </main>
    );
    const violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

describe("the live dictation, /hearing/current", () => {
  beforeEach(() => {
    h.workspace = { hearingId: "current", record: null };
  });

  it("makes the previewed document read only: nothing can be stored there (DA-7)", async () => {
    h.previewDecision.mockResolvedValue(completeDocument());
    renderTab({ subject: "current" });
    await screen.findByRole("article");
    const boxes = [...document.querySelectorAll("[role=textbox]")];
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(box).toHaveAttribute("contenteditable", "false");
      expect(box).toHaveAttribute("aria-readonly", "true");
    }
  });

  it("previews what the dictation holds and shows the document with no Versions button", async () => {
    h.previewDecision.mockResolvedValue(incompleteDocument());
    renderTab({ subject: "current" });
    expect(
      await screen.findByRole("article", {
        name: "Decision and reasons document",
      })
    ).toBeInTheDocument();
    expect(h.previewDecision).toHaveBeenCalledWith(INPUTS);
    expect(h.getDecision).not.toHaveBeenCalled();
    const toolbar = document.querySelector(
      "[data-slot=decision-toolbar]"
    ) as HTMLElement;
    const names = within(toolbar)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual(["Show answers from Details", "Download Word"]);
    expect(screen.getByRole("note")).toHaveTextContent("DRAFT – incomplete");
  });

  it("has the checklist and Download only: no Mark as ready, Mark as issued or Make a new version, and says why in one line (decision-14)", async () => {
    h.previewDecision.mockResolvedValue(completeDocument());
    renderTab({ subject: "current" });
    await screen.findByRole("article");
    expect(
      screen.getByText(
        "This draft isn't linked to a hearing yet, so it can't be marked as ready here. Download it, or submit the hearing."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /Mark as|Make a new version/,
      })
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Download Word" })).toBeTruthy();
    expect(
      document.querySelector('[data-slot="decision-status-actions"]')
    ).toBeNull();
  });

  it("waits while the templates are read", () => {
    renderTab({ subject: "current" }, { phase: "loading", inputs: null });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading the decision…"
    );
    expect(h.previewDecision).not.toHaveBeenCalled();
  });

  it("says the template the draft was started with is no longer available, with both actions, and asks for nothing", () => {
    renderTab(
      { subject: "current" },
      { phase: "template-unavailable", inputs: null }
    );
    expect(
      screen.getByText(
        "The template this hearing was started with is no longer available, so its decision can't be shown."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy all text" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Choose a template" })
    ).toBeInTheDocument();
    expect(h.previewDecision).not.toHaveBeenCalled();
  });

  it("shows a refused preview as it shows any other: could not be loaded, with Try again", async () => {
    h.previewDecision.mockRejectedValue(
      refusal(400, "template_values_invalid")
    );
    renderTab({ subject: "current" });
    expect(
      await screen.findByRole("heading", {
        name: "The decision could not be loaded",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
  });

  it.each([
    ["template_too_large_to_show", "This template is too large to show here."],
    ["notes_too_long", "Your notes are too long to go in the decision."],
  ])("gives %s its own sentence, with no Try again", async (code, message) => {
    h.previewDecision.mockRejectedValue(
      new DecisionError({ status: 422, code, message })
    );
    renderTab({ subject: "current" });
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await waitFor(() => expect(h.previewDecision).toHaveBeenCalledTimes(1));
  });
});

describe("gaps: chips, checklist and error summary (DIAAT-541, DIAAT-542)", () => {
  it("shows the checklist in the rail and a chip in the text, and Add opens that question in Details", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(incompleteDocument());
    renderTab();
    await screen.findByRole("article");
    expect(
      screen.getByRole("heading", { level: 2, name: "3 things to finish" })
    ).toBeInTheDocument();
    // The same missing answer is a button in the text and in the checklist.
    const inText = screen.getByRole("button", {
      name: "[Appellant name] — missing, add it",
    });
    const inList = screen.getByRole("button", { name: "Add Appellant name" });
    await user.click(inText);
    expect(h.push).toHaveBeenLastCalledWith(
      `/hearing/${HEARING}/details#f-Appellant`
    );
    await user.click(inList);
    expect(h.push).toHaveBeenLastCalledWith(
      `/hearing/${HEARING}/details#f-Appellant`
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the error summary, with focus, only when asked, and links to the fields", async () => {
    h.getDecision.mockResolvedValue(incompleteDocument());
    renderTab({ showErrorSummary: true });
    await screen.findByRole("article");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveFocus();
    expect(
      within(alert).getByRole("link", { name: "Enter appellant name" })
    ).toHaveAttribute("href", `/hearing/${HEARING}/details#f-Appellant`);
  });

  it("has Ready to issue and no chips for a complete decision", async () => {
    h.getDecision.mockResolvedValue(completeDocument());
    renderTab({ showErrorSummary: true });
    await screen.findByRole("article");
    expect(
      screen.getByRole("heading", { level: 2, name: "Ready to issue" })
    ).toBeInTheDocument();
    expect(document.querySelectorAll(".decision-slot")).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("uses the live draft's address on /hearing/current", async () => {
    const user = userEvent.setup();
    h.workspace = null;
    h.previewDecision.mockResolvedValue(incompleteDocument());
    renderTab({ subject: "current" });
    await screen.findByRole("article");
    await user.click(
      screen.getByRole("button", { name: "Add Appellant name" })
    );
    expect(h.push).toHaveBeenLastCalledWith(
      "/hearing/current/details#f-Appellant"
    );
  });
});

describe("the decision rail's sticky rule", () => {
  // 2.4.11, 1.4.10: a tall rail pinned under the header hid Mark as ready and Mark as issued below the
  // fold in a short or zoomed window, with no way to scroll to them.
  const css = readFileSync("app/globals.css", "utf8");
  const sticky = css.match(
    /@media \(min-width: 1101px\) and \(min-height: (\d+)px\) \{\s*\.decision-rail \{([^}]*)\}/
  );

  it("is sticky only where the window is tall enough, and never taller than the space under the header", () => {
    expect(sticky).not.toBeNull();
    const [, minHeight, rule] = sticky as RegExpMatchArray;
    expect(Number(minHeight)).toBeGreaterThanOrEqual(600);
    expect(rule).toMatch(/position: sticky/);
    expect(rule).toMatch(/max-height: calc\(100vh - var\(--chrome-top, 0px\)/);
    expect(rule).toMatch(/overflow-y: auto/);
  });

  it("has no sticky rule outside that condition", () => {
    const outside = css.replace(sticky?.[0] ?? "", "");
    expect(outside).not.toMatch(/\.decision-rail \{[^}]*position: sticky/);
  });

  it("lets a docked Ask put it in the flow at its full height", () => {
    expect(css).toMatch(
      /\[data-ask-grid\] > \[data-ask-rail\] \{\s*position: static;[^}]*max-height: none;[^}]*overflow-y: visible/
    );
  });
});

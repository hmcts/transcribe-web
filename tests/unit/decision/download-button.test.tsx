import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-544 AC 6.1.1 to 6.1.4 (decision-15): the Download Word button in the Decision tab: in every state,
// busy and not double-activated, the polite status line, the failure alert with a reference and Try again,
// stored-draft-first, and nothing written to disk on a failure. The client's calls are answered by the
// test; the browser's save (`saveBlob`) is watched.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
  createDecision: vi.fn(),
  fetchDecisionFile: vi.fn(),
  saveBlob: vi.fn(),
  workspace: null as null | {
    hearingId: string;
    record: { template: { id: string } | null } | null;
  },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: h.previewDecision,
  createDecision: h.createDecision,
  fetchDecisionFile: h.fetchDecisionFile,
}));
vi.mock("@/lib/download", () => ({ saveBlob: h.saveBlob }));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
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
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import {
  FAILED_TEXT,
  PREPARING_TEXT,
} from "@/components/workspace/decision/download-button";
import {
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = FIXTURE_HEARING_IDS.complete;
const BLOB = new Blob(["docx"]);
const INPUTS = { template_id: "t-1", values: { Appellant: "Ms Okafor" } };

function dictationValue(): DictationContextValue {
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
      transcript: {},
      notesHtml: "",
    },
  };
}

function renderTab(subject: "hearing" | "current" = "hearing") {
  return render(
    <main>
      <DictationContextProvider value={dictationValue()}>
        <DecisionTab subject={subject} />
      </DictationContextProvider>
    </main>
  );
}

const button = () => screen.getByRole("button", { name: "Download Word" });
const statusLine = () =>
  document.querySelector<HTMLElement>('[data-slot="decision-download-status"]');

function fileOf(name: string) {
  return { blob: BLOB, contentDisposition: `attachment; filename="${name}"` };
}

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  for (const mock of [
    h.getDecision,
    h.previewDecision,
    h.createDecision,
    h.fetchDecisionFile,
    h.saveBlob,
  ])
    mock.mockReset();
  h.workspace = { hearingId: HEARING, record: { template: { id: "t-1" } } };
});

describe("Download Word is in the toolbar in every state (AC 6.1.1)", () => {
  const states: [string, () => DecisionDocument][] = [
    ["draft", () => ({ ...completeDocument(), state: "draft" })],
    ["incomplete", () => ({ ...incompleteDocument(), state: "draft" })],
    ["ready", () => ({ ...completeDocument(), state: "ready" })],
    ["issued", issuedDocument],
    [
      "none (nothing stored yet)",
      () => ({ ...completeDocument(), state: "none" }),
    ],
  ];

  it.each(
    states
  )("%s: the button is there, in the actions group, with its icon hidden from assistive technology", async (_name, make) => {
    h.getDecision.mockResolvedValue(make());
    renderTab();
    await screen.findByRole("article");
    const group = within(
      screen.getByRole("group", { name: "Decision actions" })
    );
    const download = group.getByRole("button", { name: "Download Word" });
    expect(download).not.toHaveAttribute("aria-disabled");
    expect(download).not.toHaveAttribute("disabled");
    expect(download.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true"
    );
  });

  it("/hearing/current has it too", async () => {
    h.workspace = { hearingId: "current", record: null };
    h.previewDecision.mockResolvedValue(incompleteDocument());
    renderTab("current");
    await screen.findByRole("article");
    expect(button()).toBeInTheDocument();
  });
});

describe("a successful download", () => {
  it("a stored draft: asks for the document, saves it under the API's name and says so", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "draft" });
    h.fetchDecisionFile.mockResolvedValue(fileOf("IA-50123-2025 (draft).docx"));
    renderTab();
    await screen.findByRole("article");

    await user.click(button());

    await waitFor(() =>
      expect(statusLine()).toHaveTextContent(
        "Downloaded IA-50123-2025 (draft).docx."
      )
    );
    expect(h.createDecision).not.toHaveBeenCalled();
    expect(h.fetchDecisionFile).toHaveBeenCalledWith({
      kind: "hearing",
      hearingId: HEARING,
    });
    expect(h.saveBlob).toHaveBeenCalledWith(BLOB, "IA-50123-2025 (draft).docx");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with nothing stored yet: stores the draft first, then the document, and the page takes the stored decision", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "none" });
    h.createDecision.mockImplementation(async () => {
      calls.push("create");
      return {
        ...completeDocument(),
        state: "draft",
        version: 1,
        saved_at: "2026-11-26T10:00:00Z",
      };
    });
    h.fetchDecisionFile.mockImplementation(async () => {
      calls.push("document");
      return fileOf("IA-1.docx");
    });
    renderTab();
    await screen.findByRole("article");
    expect(
      document.querySelector('[data-slot="decision-toolbar"] p')?.textContent
    ).toMatch(/not saved yet/);

    await user.click(button());
    await waitFor(() => expect(h.saveBlob).toHaveBeenCalled());

    expect(calls).toEqual(["create", "document"]);
    expect(h.createDecision).toHaveBeenCalledWith(HEARING);
    // The toolbar now says the decision is stored.
    expect(
      document.querySelector('[data-slot="decision-toolbar"] p')?.textContent
    ).toMatch(/draft, saved/);
  });

  it("/hearing/current: the stateless route with the page's inputs, no create", async () => {
    const user = userEvent.setup();
    h.workspace = { hearingId: "current", record: null };
    h.previewDecision.mockResolvedValue(incompleteDocument());
    h.fetchDecisionFile.mockResolvedValue(fileOf("decision (draft).docx"));
    renderTab("current");
    await screen.findByRole("article");

    await user.click(button());
    await waitFor(() => expect(h.saveBlob).toHaveBeenCalled());

    expect(h.createDecision).not.toHaveBeenCalled();
    expect(h.fetchDecisionFile).toHaveBeenCalledWith({
      kind: "draft",
      inputs: INPUTS,
    });
    expect(h.saveBlob).toHaveBeenCalledWith(BLOB, "decision (draft).docx");
  });

  it("an issued decision downloads too", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(issuedDocument());
    h.fetchDecisionFile.mockResolvedValue(fileOf("IA-1.docx"));
    renderTab();
    await screen.findByRole("article");
    await user.click(button());
    await waitFor(() =>
      expect(h.saveBlob).toHaveBeenCalledWith(BLOB, "IA-1.docx")
    );
    expect(h.createDecision).not.toHaveBeenCalled();
  });
});

describe("while the file is being made", () => {
  it("is aria-disabled (not disabled), says so politely, ignores a second activation, then says what was saved", async () => {
    const user = userEvent.setup();
    const pending = deferred<ReturnType<typeof fileOf>>();
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "draft" });
    h.fetchDecisionFile.mockReturnValue(pending.promise);
    renderTab();
    await screen.findByRole("article");

    await user.click(button());
    expect(button()).toHaveAttribute("aria-disabled", "true");
    expect(button()).not.toHaveAttribute("disabled");
    expect(statusLine()).toHaveTextContent(PREPARING_TEXT);
    expect(statusLine()).toHaveAttribute("role", "status");
    expect(statusLine()).toHaveAttribute("aria-live", "polite");

    await user.click(button());
    button().focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(h.fetchDecisionFile).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button());

    await act(async () => pending.resolve(fileOf("IA-9.docx")));
    await waitFor(() =>
      expect(statusLine()).toHaveTextContent("Downloaded IA-9.docx.")
    );
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(h.saveBlob).toHaveBeenCalledTimes(1);

    // And it works again.
    h.fetchDecisionFile.mockResolvedValue(fileOf("IA-9.docx"));
    await user.click(button());
    await waitFor(() => expect(h.saveBlob).toHaveBeenCalledTimes(2));
  });

  it("is operable from the keyboard", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "draft" });
    h.fetchDecisionFile.mockResolvedValue(fileOf("IA-2.docx"));
    renderTab();
    await screen.findByRole("article");
    button().focus();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(h.saveBlob).toHaveBeenCalledWith(BLOB, "IA-2.docx")
    );
  });
});

describe("a failed download (AC 6.1.4)", () => {
  async function fail(error: unknown) {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "draft" });
    h.fetchDecisionFile.mockRejectedValueOnce(error);
    renderTab();
    await screen.findByRole("article");
    await user.click(button());
    const alert = await screen.findByRole("alert");
    return { user, alert };
  }

  it("a persistent alert says what happened and what to do, with the reference, and nothing is saved", async () => {
    const { alert } = await fail(
      new DecisionError({
        status: 500,
        code: "render_failed",
        message: "template engine: Reasons box 3",
        requestId: "req-8a21",
      })
    );
    expect(alert).toHaveTextContent(FAILED_TEXT);
    expect(alert).toHaveTextContent("Reference req-8a21");
    expect(
      within(alert).getByRole("button", { name: "Try again" })
    ).toBeInTheDocument();
    // The API's own wording and the problem list are not the judge's sentence.
    expect(alert).not.toHaveTextContent("template engine");
    expect(h.saveBlob).not.toHaveBeenCalled();
    expect(statusLine()?.textContent).toBe("");
    expect(button()).not.toHaveAttribute("aria-disabled");
    // Persistent: it does not time out.
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("no reference line when the response carried none", async () => {
    const { alert } = await fail(
      new DecisionError({ status: 0, code: "network", message: "offline" })
    );
    expect(alert).toHaveTextContent(FAILED_TEXT);
    expect(alert).not.toHaveTextContent("Reference");
  });

  it.each([
    [401, "not_authenticated"],
    [404, "template_not_available"],
    [404, "hearing_not_found"],
    [409, "template_file_missing"],
    [0, "timeout"],
  ])("%s %s is the same alert", async (status, code) => {
    const { alert } = await fail(
      new DecisionError({ status, code, message: "x", requestId: "r-1" })
    );
    expect(alert).toHaveTextContent(FAILED_TEXT);
    expect(h.saveBlob).not.toHaveBeenCalled();
  });

  it("a failure that is not a DecisionError is the same alert", async () => {
    const { alert } = await fail(new Error("odd"));
    expect(alert).toHaveTextContent(FAILED_TEXT);
    expect(alert).not.toHaveTextContent("Reference");
  });

  it("focus stays on the button after a failure", async () => {
    await fail(new DecisionError({ status: 500, code: "x", message: "x" }));
    expect(document.activeElement).toBe(button());
  });

  it("Try again makes the file, clears the alert and returns focus to the button", async () => {
    const { user, alert } = await fail(
      new DecisionError({
        status: 500,
        code: "x",
        message: "x",
        requestId: "r",
      })
    );
    h.fetchDecisionFile.mockResolvedValue(fileOf("IA-3.docx"));
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(h.saveBlob).toHaveBeenCalledWith(BLOB, "IA-3.docx")
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(button());
    expect(statusLine()).toHaveTextContent("Downloaded IA-3.docx.");
  });

  it("a second failure shows the alert again with the new reference", async () => {
    const { user, alert } = await fail(
      new DecisionError({
        status: 500,
        code: "x",
        message: "x",
        requestId: "r-1",
      })
    );
    h.fetchDecisionFile.mockRejectedValue(
      new DecisionError({
        status: 500,
        code: "x",
        message: "x",
        requestId: "r-2",
      })
    );
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Reference r-2")
    );
    expect(h.saveBlob).not.toHaveBeenCalled();
  });

  it("a draft that could not be stored: the alert, no document asked for, nothing saved", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "none" });
    h.createDecision.mockRejectedValue(
      new DecisionError({
        status: 404,
        code: "template_not_available",
        message: "gone",
        requestId: "r-9",
      })
    );
    renderTab();
    await screen.findByRole("article");
    await user.click(button());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Reference r-9");
    expect(h.fetchDecisionFile).not.toHaveBeenCalled();
    expect(h.saveBlob).not.toHaveBeenCalled();
  });
});

describe("accessibility and privacy", () => {
  it("has no axe violations at rest, while preparing and after a failure", async () => {
    const user = userEvent.setup();
    const pending = deferred<ReturnType<typeof fileOf>>();
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "draft" });
    h.fetchDecisionFile.mockReturnValue(pending.promise);
    const { container } = renderTab();
    await screen.findByRole("article");
    let violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);

    await user.click(button());
    violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);

    await act(async () =>
      pending.reject(
        new DecisionError({
          status: 500,
          code: "x",
          message: "x",
          requestId: "r",
        })
      )
    );
    await screen.findByRole("alert");
    violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });

  it("puts no file name or text in the console", async () => {
    const user = userEvent.setup();
    const logged: unknown[][] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const)
      vi.spyOn(console, method).mockImplementation((...args) => {
        logged.push(args);
      });
    h.getDecision.mockResolvedValue({ ...completeDocument(), state: "draft" });
    h.fetchDecisionFile.mockResolvedValue(fileOf("IA-SEEDED-77.docx"));
    renderTab();
    await screen.findByRole("article");
    await user.click(button());
    await waitFor(() => expect(h.saveBlob).toHaveBeenCalled());
    expect(JSON.stringify(logged)).not.toContain("SEEDED");
    vi.restoreAllMocks();
  });
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-539, DA-11: "Details has changed since you edited this box" with "Use the filled-in text". The
// notice is shown for a block whose `source_changed` is true, the button resets the block and the
// returned document is applied, and a 409 (the decision changed elsewhere) is handled. The client is
// replaced by calls the test answers; the hook's own rules are in `use-autosave.test.tsx`.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
  saveBlock: vi.fn(),
  resetBlock: vi.fn(),
  success: vi.fn(),
  workspace: null as null | {
    hearingId: string;
    record: { template: { id: string } | null } | null;
  },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: h.previewDecision,
  saveBlock: h.saveBlock,
  resetBlock: h.resetBlock,
}));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: h.success, error: vi.fn() },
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
  }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import { SourceChangedNotice } from "@/components/workspace/decision/source-changed-notice";
import {
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  issuedDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = FIXTURE_HEARING_IDS.complete;
const TITLE = "Details has changed since you edited this box.";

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
      inputs: { template_id: "t-1" },
      transcript: { background: [] } as never,
      notesHtml: "",
    },
  };
}

/** The decision with "Reasons" edited by the judge and its source changed since (stored, version `version`). */
function sourceChanged(
  version = 4,
  base: DecisionDocument = completeDocument()
): DecisionDocument {
  const doc = structuredClone(base);
  doc.blocks.Reasons.paragraphs = [{ text: "My own reasons." }];
  doc.blocks.Reasons.edited = true;
  doc.blocks.Reasons.source_changed = true;
  doc.state = "draft";
  doc.version = version;
  return doc;
}

/** The same decision after "Use the filled-in text": the box follows its source again, a new version. */
function afterReset(version = 5): DecisionDocument {
  const doc = completeDocument();
  doc.state = "draft";
  doc.version = version;
  doc.blocks.Reasons.paragraphs = [{ text: "The corrected answer." }];
  return doc;
}

const refusal = (status: number, code: string, document?: DecisionDocument) =>
  new DecisionError({ status, code, message: `refused: ${code}`, document });

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function renderTab(doc: DecisionDocument) {
  h.getDecision.mockResolvedValue(doc);
  const view = render(
    <DictationContextProvider value={dictationValue()}>
      <DecisionTab subject="hearing" />
    </DictationContextProvider>
  );
  await tick(0);
  return view;
}

/** A notes box, by its section: its name says where it came from (DIAAT-539 AC 1.2.1). */
const textbox = (section: string) =>
  screen.getByRole("textbox", {
    name: `${section} (from your notes)`,
  }) as HTMLElement;
const group = (section: string) =>
  screen.getByRole("group", { name: `${section} (from your notes)` });
const words = (box: HTMLElement) =>
  [...box.children].map((child) => child.textContent);
const useFilledIn = () =>
  screen.queryByRole("button", { name: /^Use the filled-in text/ });

beforeEach(() => {
  vi.useFakeTimers();
  for (const fn of Object.values(h)) {
    if (typeof fn === "function" && "mockReset" in fn) fn.mockReset();
  }
  h.workspace = { hearingId: HEARING, record: { template: { id: "t-1" } } };
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the notice (DA-11)", () => {
  it("is shown for a block whose source changed after the judge's edit, after the textbox and never inside it", async () => {
    await renderTab(sourceChanged());
    const reasons = group("Reasons");
    const notice = within(reasons).getByText(TITLE).closest("[data-slot]");
    expect(notice).toHaveAttribute("data-slot", "decision-source-changed");
    expect(notice).toHaveAttribute("role", "status");
    expect(textbox("Reasons").contains(notice)).toBe(false);
    // Named by its block, so that several notices on screen are told apart.
    expect(
      within(reasons).getByRole("button", {
        name: "Use the filled-in text for “Reasons”",
      })
    ).toBeInTheDocument();
    // The edit wins: the judge's words are still in the box.
    expect(words(textbox("Reasons"))).toEqual(["My own reasons."]);
  });

  it("is not shown when no source changed, and only the changed block has one", async () => {
    const { unmount } = await renderTab(completeDocument());
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(useFilledIn()).toBeNull();
    unmount();
    await renderTab(sourceChanged());
    expect(screen.getAllByText(TITLE)).toHaveLength(1);
    expect(within(group("Evidence")).queryByText(TITLE)).toBeNull();
  });

  it("is not offered on an issued decision, where nothing can be saved", async () => {
    const doc = issuedDocument();
    doc.blocks.Reasons.edited = true;
    doc.blocks.Reasons.source_changed = true;
    await renderTab(doc);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(useFilledIn()).toBeNull();
  });
});

describe("Use the filled-in text", () => {
  it("resets the block against the document's version, applies the answer, draws the filled-in words and returns focus to the box", async () => {
    await renderTab(sourceChanged(4));
    h.resetBlock.mockResolvedValueOnce(afterReset(5));
    const box = textbox("Reasons");
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    await tick(0);
    expect(h.resetBlock).toHaveBeenCalledTimes(1);
    expect(h.resetBlock).toHaveBeenCalledWith(HEARING, "Reasons", 4);
    // The answer is the page's document now: the box follows its source, the notice is gone.
    expect(words(box)).toEqual(["The corrected answer."]);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(group("Reasons")).not.toHaveAttribute("data-edited");
    expect(box).toHaveFocus();
    expect(h.success).toHaveBeenCalledWith(
      "“Reasons” now follows the filled-in text."
    );
  });

  it("replaces words typed in the box and not yet saved, and saves nothing afterwards", async () => {
    await renderTab(sourceChanged(4));
    const box = textbox("Reasons");
    box.replaceChildren(
      Object.assign(document.createElement("div"), {
        textContent: "Typed a moment ago.",
      })
    );
    fireEvent.input(box);
    h.resetBlock.mockResolvedValueOnce(afterReset(5));
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    await tick(0);
    expect(words(box)).toEqual(["The corrected answer."]);
    // The 2 s save of the typed words must not write the old words back as a new edit.
    await tick(10_000);
    expect(h.saveBlock).not.toHaveBeenCalled();
  });

  it("is a conflict when the decision changed elsewhere (409): nothing is reset, the latest document is shown, the judge's words stay, and it says so", async () => {
    await renderTab(sourceChanged(4));
    // Another window saved version 7, and the box is still edited and still changed.
    const latest = sourceChanged(7);
    h.resetBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", latest)
    );
    const box = textbox("Reasons");
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    await tick(0);
    const alert = within(group("Reasons")).getByRole("alert");
    expect(alert).toHaveTextContent("changed somewhere else");
    expect(alert).toHaveTextContent("nothing was reset");
    expect(alert).toHaveTextContent("Your words are still here");
    expect(words(box)).toEqual(["My own reasons."]);
    expect(h.success).not.toHaveBeenCalled();
    // The button is still there, and the next press goes against the version the 409 carried.
    h.resetBlock.mockResolvedValueOnce(afterReset(8));
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    await tick(0);
    expect(h.resetBlock).toHaveBeenLastCalledWith(HEARING, "Reasons", 7);
    expect(words(box)).toEqual(["The corrected answer."]);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("drops the refusal's sentence when the latest document no longer needs the notice", async () => {
    await renderTab(sourceChanged(4));
    // Reset elsewhere meanwhile: the box already follows its source.
    h.resetBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", afterReset(6))
    );
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    await tick(0);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(words(textbox("Reasons"))).toEqual(["The corrected answer."]);
  });

  it("keeps the judge's words and says so when the reset fails, and works on the next press", async () => {
    await renderTab(sourceChanged(4));
    h.resetBlock.mockRejectedValueOnce(
      new DecisionError({ status: 500, code: "unknown", message: "boom" })
    );
    const box = textbox("Reasons");
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    await tick(0);
    expect(within(group("Reasons")).getByRole("alert")).toHaveTextContent(
      "The box couldn't be reset. Your words are still here. Try again."
    );
    expect(words(box)).toEqual(["My own reasons."]);
    h.resetBlock.mockResolvedValueOnce(afterReset(5));
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    await tick(0);
    expect(words(box)).toEqual(["The corrected answer."]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("waits for a save that is out, so that two requests never race on the version", async () => {
    await renderTab(sourceChanged(4));
    let finishSave!: (doc: DecisionDocument) => void;
    h.saveBlock.mockReturnValueOnce(
      new Promise<DecisionDocument>((resolve) => {
        finishSave = resolve;
      })
    );
    const box = textbox("Reasons");
    box.replaceChildren(
      Object.assign(document.createElement("div"), { textContent: "Typed." })
    );
    fireEvent.input(box);
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    h.resetBlock.mockResolvedValueOnce(afterReset(6));
    await act(async () => {
      fireEvent.click(useFilledIn() as HTMLElement);
    });
    expect(h.resetBlock).not.toHaveBeenCalled();
    const saved = sourceChanged(5);
    saved.blocks.Reasons.paragraphs = [{ text: "Typed." }];
    await act(async () => {
      finishSave(saved);
    });
    await tick(0);
    expect(h.resetBlock).toHaveBeenCalledWith(HEARING, "Reasons", 5);
  });
});

describe("the notice on its own", () => {
  it("does nothing more while a reset is on its way, and keeps focus on its button", () => {
    const onUseFilledIn = vi.fn().mockResolvedValue(true);
    render(
      <SourceChangedNotice
        label="Reasons"
        status="busy"
        onUseFilledIn={onUseFilledIn}
      />
    );
    const button = screen.getByRole("button", { name: /Using the filled-in/ });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(onUseFilledIn).not.toHaveBeenCalled();
  });
});

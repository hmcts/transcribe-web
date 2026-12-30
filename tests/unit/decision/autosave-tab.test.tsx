import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-539 AC 1.2.2, DIAAT-543, S-5.4, AC-X15, D24: the autosave as the judge meets it in the Decision tab:
// typing in a block, the saved line, a failure, a conflict and leaving. The client is replaced by calls
// the test answers; the hook's own rules are in `use-autosave.test.tsx`.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
  saveBlock: vi.fn(),
  push: vi.fn(),
  workspace: null as null | {
    hearingId: string;
    record: { template: { id: string } | null } | null;
  },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: h.previewDecision,
  saveBlock: h.saveBlock,
}));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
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

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import {
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { useDecisionAutosave } from "@/lib/decision/autosave-context";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  issuedDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = FIXTURE_HEARING_IDS.complete;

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

function stored(
  tag: string,
  texts: string[],
  version: number,
  base: DecisionDocument = completeDocument()
): DecisionDocument {
  const doc = structuredClone(base);
  doc.blocks[tag].paragraphs = texts.map((text) => ({ text }));
  doc.blocks[tag].edited = true;
  doc.state = "draft";
  doc.version = version;
  doc.saved_at = "2026-12-15T10:42:00Z";
  return doc;
}

const refusal = (status: number, code: string, document?: DecisionDocument) =>
  new DecisionError({ status, code, message: `refused: ${code}`, document });

async function renderTab(
  doc: DecisionDocument = completeDocument(),
  subject: "hearing" | "current" = "hearing",
  toolbarActions?: ComponentProps<typeof DecisionTab>["toolbarActions"]
) {
  h.getDecision.mockResolvedValue(doc);
  h.previewDecision.mockResolvedValue(doc);
  const view = render(
    <DictationContextProvider value={dictationValue()}>
      <DecisionTab subject={subject} toolbarActions={toolbarActions} />
    </DictationContextProvider>
  );
  await tick(0);
  return view;
}

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** A notes box, by its section: its name says where it came from (DIAAT-539 AC 1.2.1). */
const textbox = (section: string) =>
  screen.getByRole("textbox", {
    name: `${section} (from your notes)`,
  }) as HTMLElement;

/** What a judge's typing leaves: the box holds these paragraphs, and an input event says so. */
function type(box: HTMLElement, texts: string[]) {
  box.replaceChildren(
    ...texts.map((text) => {
      const div = document.createElement("div");
      div.textContent = text;
      return div;
    })
  );
  fireEvent.input(box);
}

const words = (box: HTMLElement) =>
  [...box.children].map((child) => child.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  h.getDecision.mockReset();
  h.previewDecision.mockReset();
  h.saveBlock.mockReset();
  h.push.mockReset();
  h.workspace = { hearingId: HEARING, record: { template: { id: "t-1" } } };
});
afterEach(() => {
  vi.useRealTimers();
});

describe("typing in a block", () => {
  it("saves 2 seconds after the last input and the toolbar says draft, saved with the time", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["My reasons."], 1));
    await renderTab();
    const box = textbox("Reasons");
    type(box, ["My reasons."]);
    await tick(1999);
    expect(h.saveBlock).not.toHaveBeenCalled();
    await tick(1);
    expect(h.saveBlock).toHaveBeenCalledWith(
      HEARING,
      "Reasons",
      ["My reasons."],
      null
    );
    const status = document.querySelector('[data-slot="decision-save-status"]');
    expect(status).toHaveTextContent(/^draft, saved \d\d:\d\d$/);
    // The judge's words stay in the box and are in the saved document.
    expect(words(box)).toEqual(["My reasons."]);
  });

  it("saves when focus leaves the block", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["My reasons."], 1));
    await renderTab();
    const box = textbox("Reasons");
    type(box, ["My reasons."]);
    fireEvent.blur(box);
    await tick(0);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("does not save a block that was only focused and left", async () => {
    await renderTab();
    const box = textbox("Reasons");
    fireEvent.focus(box);
    fireEvent.blur(box);
    await tick(10_000);
    expect(h.saveBlock).not.toHaveBeenCalled();
  });

  it("says once per save, not per keystroke: the status text does not change while typing", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["My reasons."], 1));
    await renderTab();
    const status = document.querySelector(
      '[data-slot="decision-save-status"]'
    ) as HTMLElement;
    const before = status.firstElementChild;
    const box = textbox("Reasons");
    type(box, ["M"]);
    type(box, ["My"]);
    type(box, ["My reasons."]);
    expect(status.firstElementChild).toBe(before);
    expect(status).toHaveTextContent("draft, not saved yet");
    await tick(2000);
    expect(status.firstElementChild).not.toBe(before);
  });

  it("keeps typing that arrives while the save is out, and saves it with the new version", async () => {
    let finish!: (doc: DecisionDocument) => void;
    h.saveBlock.mockReturnValueOnce(
      new Promise<DecisionDocument>((resolve) => {
        finish = resolve;
      })
    );
    h.saveBlock.mockResolvedValueOnce(
      stored("Reasons", ["My reasons, more."], 2)
    );
    await renderTab();
    const box = textbox("Reasons");
    type(box, ["My reasons."]);
    await tick(2000);
    type(box, ["My reasons, more."]);
    await act(async () => {
      finish(stored("Reasons", ["My reasons."], 1));
    });
    // The server's answer (the first words) did not take the judge's newer words away, and it is no conflict.
    expect(words(box)).toEqual(["My reasons, more."]);
    expect(screen.queryByRole("alert")).toBeNull();
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls[1]).toEqual([
      HEARING,
      "Reasons",
      ["My reasons, more."],
      1,
    ]);
  });
});

describe("a save that fails", () => {
  it("says Not saved with Try again, shows the persistent alert, keeps the text, and works on Try again", async () => {
    h.saveBlock.mockRejectedValueOnce(refusal(0, "network"));
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["My reasons."], 1));
    await renderTab();
    const box = textbox("Reasons");
    type(box, ["My reasons."]);
    await tick(2000);

    const status = document.querySelector(
      '[data-slot="decision-save-status"]'
    ) as HTMLElement;
    expect(status).toHaveTextContent("Not saved");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Your changes to “Reasons” haven't been saved. Your text is still here."
    );
    expect(words(box)).toEqual(["My reasons."]);
    // It does not go by itself.
    await tick(5 * 60_000);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(h.saveBlock).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    await tick(0);
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(status).toHaveTextContent(/^draft, saved \d\d:\d\d$/);
  });
});

describe("a conflict", () => {
  async function conflicted() {
    h.saveBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", stored("Reasons", ["Theirs."], 5))
    );
    await renderTab();
    const box = textbox("Reasons");
    type(box, ["Mine."]);
    await tick(2000);
    return box;
  }

  it("shows the notice in the block, leaves focus in the textbox and keeps the judge's text", async () => {
    h.saveBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", stored("Reasons", ["Theirs."], 5))
    );
    await renderTab();
    const box = textbox("Reasons");
    box.focus();
    type(box, ["Mine."]);
    await tick(2000);
    const group = screen.getByRole("group", {
      name: "Reasons (from your notes)",
    });
    const notice = within(group).getByRole("alert");
    expect(notice).toHaveTextContent(
      "This decision was changed somewhere else."
    );
    // Focus stays where the judge is typing: the next keystrokes land in the textbox (AC-X15).
    expect(notice).not.toHaveFocus();
    expect(box).toHaveFocus();
    expect(box.contains(notice)).toBe(false);
    // Neither overwritten nor discarded.
    expect(words(box)).toEqual(["Mine."]);
    await tick(10_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("Keep my version saves against the new version, and the judge's words stay", async () => {
    const box = await conflicted();
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Mine."], 6));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Keep my version/ }));
    });
    await tick(0);
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls[1]).toEqual([
      HEARING,
      "Reasons",
      ["Mine."],
      5,
    ]);
    expect(
      within(
        screen.getByRole("group", { name: "Reasons (from your notes)" })
      ).queryByRole("alert")
    ).toBeNull();
    expect(words(box)).toEqual(["Mine."]);
    expect(box).toHaveFocus();
  });

  it("Use the latest drops the judge's text and shows the server's", async () => {
    const box = await conflicted();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Use the latest/ }));
    });
    await tick(0);
    expect(words(box)).toEqual(["Theirs."]);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box).toHaveFocus();
  });
});

describe("leaving", () => {
  it("asks before the tab closes while words are unsaved, and saves a link first", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["My reasons."], 1));
    await renderTab();
    const closing = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(closing()).toBe(false);
    type(textbox("Reasons"), ["My reasons."]);
    expect(closing()).toBe(true);

    const link = document.createElement("a");
    link.href = "/hearing/abc/notes";
    document.body.append(link);
    await act(async () => {
      fireEvent.click(link);
    });
    await tick(0);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith("/hearing/abc/notes");
    expect(closing()).toBe(false);
    link.remove();
  });

  it("saves what is waiting when the tab is left", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["My reasons."], 1));
    const { unmount } = await renderTab();
    type(textbox("Reasons"), ["My reasons."]);
    unmount();
    await tick(0);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });
});

describe("where nothing is saved", () => {
  it("does not save an issued decision, and its boxes are not editable", async () => {
    await renderTab(issuedDocument());
    const box = textbox("Reasons");
    expect(box).toHaveAttribute("contenteditable", "false");
    type(box, ["Typed anyway."]);
    await tick(10_000);
    expect(h.saveBlock).not.toHaveBeenCalled();
  });

  it("does not save on /hearing/current, which has nothing to store into", async () => {
    h.workspace = { hearingId: "current", record: null };
    await renderTab(completeDocument(), "current");
    await tick(1000);
    const box = textbox("Reasons");
    type(box, ["Typed anyway."]);
    await tick(10_000);
    expect(h.saveBlock).not.toHaveBeenCalled();
  });
});

describe("what a toolbar action can reach (decision-14, decision-18)", () => {
  /** A stand-in for Mark as ready: it flushes first, as the contract says. */
  function Action({ onFlushed }: { onFlushed: (saved: boolean) => void }) {
    const autosave = useDecisionAutosave();
    return (
      <button
        type="button"
        onClick={async () => onFlushed((await autosave?.flush()) ?? false)}
      >
        Stand-in action
      </button>
    );
  }

  it("flush on a clean tab says true, and typing afterwards still saves", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["My reasons."], 1));
    const onFlushed = vi.fn();
    await renderTab(completeDocument(), "hearing", {
      versions: <Action onFlushed={onFlushed} />,
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stand-in action" }));
    });
    expect(onFlushed).toHaveBeenCalledWith(true);
    expect(h.saveBlock).not.toHaveBeenCalled();
    type(textbox("Reasons"), ["My reasons."]);
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("flush saves what is waiting before the action goes on", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["My reasons."], 1));
    const onFlushed = vi.fn();
    await renderTab(completeDocument(), "hearing", {
      versions: <Action onFlushed={onFlushed} />,
    });
    type(textbox("Reasons"), ["My reasons."]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stand-in action" }));
    });
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(onFlushed).toHaveBeenCalledWith(true);
  });
});

describe("two blocks in conflict at once", () => {
  it("each notice's buttons name their block, and only the first takes focus, when nothing else has it", async () => {
    const theirs = stored(
      "Evidence",
      ["Theirs on Evidence."],
      5,
      stored("Reasons", ["Theirs."], 5)
    );
    h.saveBlock.mockRejectedValueOnce(refusal(409, "decision_changed", theirs));
    await renderTab();
    type(textbox("Reasons"), ["Mine."]);
    type(textbox("Evidence"), ["Mine on Evidence."]);
    await tick(2000);
    const alerts = screen
      .getAllByRole("alert")
      .filter(
        (alert) => alert.getAttribute("data-slot") === "decision-conflict"
      );
    expect(alerts).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: "Keep my version of “Reasons”" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Keep my version of “Evidence”" })
    ).toBeInTheDocument();
    expect(
      alerts.filter((alert) => alert === document.activeElement)
    ).toHaveLength(1);
  });
});

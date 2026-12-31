import { act, fireEvent, renderHook } from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-539 AC 1.2.2, DIAAT-543, S-5.4, AC-X15, D24: saving what the judge types. The client is replaced
// by calls the test answers by hand; time is faked, so "2 s" means exactly 2000 ms.

const h = vi.hoisted(() => ({
  saveBlock: vi.fn(),
  getDecision: vi.fn(),
  resetBlock: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/lib/decision/api", () => ({
  saveBlock: h.saveBlock,
  getDecision: h.getDecision,
  resetBlock: h.resetBlock,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));

import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import {
  AUTOSAVE_DELAY_MS,
  failureMessage,
  LEAVE_MESSAGE,
  type SaveFailure,
  useAutosave,
} from "@/lib/decision/use-autosave";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";

const HEARING = FIXTURE_HEARING_IDS.complete;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The decision after a save of `tag`: stored, edited, at `version`. */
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

/** What the page does with the hook: it holds the document and takes what a save answers with. */
function mount(
  initial: DecisionDocument | null = completeDocument(),
  options: { readOnly?: boolean } = {}
) {
  const apply = vi.fn();
  const view = renderHook(
    ({ doc }: { doc: DecisionDocument | null }) => {
      const [held, setHeld] = useState(doc);
      const take = useCallback((next: DecisionDocument) => {
        apply(next);
        setHeld(next);
      }, []);
      const autosave = useAutosave({
        hearingId: HEARING,
        document: held,
        apply: take,
        readOnly: options.readOnly,
      });
      return { autosave, held };
    },
    { initialProps: { doc: initial } }
  );
  return { ...view, apply };
}

/** Time passes and the promises it set going settle. */
async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}
const settle = () => tick(0);

function blurFrom(tag: string, relatedTarget: Node | null = null) {
  const group = document.createElement("div");
  group.dataset.slot = "decision-block";
  group.dataset.tag = tag;
  const box = document.createElement("div");
  group.append(box);
  document.body.append(group);
  return { event: { target: box, relatedTarget } as never, group, box };
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  h.saveBlock.mockReset();
  h.resetBlock.mockReset();
  h.getDecision.mockReset();
  h.push.mockReset();
});
afterEach(() => {
  setVisibility("visible");
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("when it saves", () => {
  it("saves 2 seconds after the last input in a block, and not before", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["New words."], 1));
    const { result } = mount();
    expect(AUTOSAVE_DELAY_MS).toBe(2000);
    act(() => result.current.autosave.onParagraphs("Reasons", ["New words."]));
    await tick(1999);
    expect(h.saveBlock).not.toHaveBeenCalled();
    await tick(1);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(h.saveBlock).toHaveBeenCalledWith(
      HEARING,
      "Reasons",
      ["New words."],
      null
    );
  });

  it("starts the 2 seconds again at each input", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Three"], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["One"]));
    await tick(1500);
    act(() => result.current.autosave.onParagraphs("Reasons", ["Two"]));
    await tick(1500);
    act(() => result.current.autosave.onParagraphs("Reasons", ["Three"]));
    await tick(1999);
    expect(h.saveBlock).not.toHaveBeenCalled();
    await tick(1);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(h.saveBlock.mock.calls[0][2]).toEqual(["Three"]);
  });

  it("saves at once when focus leaves the block", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    const { event } = blurFrom("Reasons");
    act(() => result.current.autosave.onGroupBlur(event));
    await settle();
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    // The timer was cancelled: nothing is sent twice.
    await tick(5000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("does not save when focus only moves inside the block", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    const inside = document.createElement("button");
    const { event, group } = blurFrom("Reasons");
    group.append(inside);
    act(() =>
      result.current.autosave.onGroupBlur({
        ...(event as object),
        relatedTarget: inside,
      } as never)
    );
    await settle();
    expect(h.saveBlock).not.toHaveBeenCalled();
  });

  it("saves when the page is hidden", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    act(() => setVisibility("hidden"));
    await settle();
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("saves what is waiting when the tab goes away", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 1));
    const { result, unmount } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    unmount();
    await settle();
    expect(h.saveBlock).toHaveBeenCalledWith(
      HEARING,
      "Reasons",
      ["Typed."],
      null
    );
  });

  it("flush saves now and says whether everything is saved", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.autosave.flush();
    });
    expect(saved).toBe(true);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(result.current.autosave.unsaved).toBe(false);
  });
});

describe("what is not saved", () => {
  it("does not save a block that was only focused, or whose words are as they were", async () => {
    const { result } = mount();
    act(() =>
      result.current.autosave.onParagraphs("Reasons", [
        "I accept the appellant's account of the events in 2023.",
        "That account is consistent with the country evidence.",
      ])
    );
    const { event } = blurFrom("Reasons");
    act(() => result.current.autosave.onGroupBlur(event));
    await tick(5000);
    expect(h.saveBlock).not.toHaveBeenCalled();
    expect(result.current.autosave.unsaved).toBe(false);
  });

  it("does not save the marker of an empty dictated box as words", async () => {
    const { result } = mount(incompleteDocument());
    act(() => result.current.autosave.onParagraphs("Reasons", []));
    await tick(5000);
    expect(h.saveBlock).not.toHaveBeenCalled();
  });

  it("never starts a save on an issued decision", async () => {
    const { result } = mount(issuedDocument());
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    const { event } = blurFrom("Reasons");
    act(() => result.current.autosave.onGroupBlur(event));
    await tick(5000);
    expect(h.saveBlock).not.toHaveBeenCalled();
    expect(result.current.autosave.unsaved).toBe(false);
  });

  it("never starts a save on an older version, or where nothing can be stored", async () => {
    const old = completeDocument();
    old.view = { version: 2, current: false };
    const viewing = mount(old);
    act(() => viewing.result.current.autosave.onParagraphs("Reasons", ["x"]));
    const readOnly = mount(completeDocument(), { readOnly: true });
    act(() => readOnly.result.current.autosave.onParagraphs("Reasons", ["x"]));
    await tick(5000);
    expect(h.saveBlock).not.toHaveBeenCalled();
  });
});

describe("one request in flight, the latest text wins", () => {
  it("queues later edits behind the request and sends the latest words, with the version it was told", async () => {
    const first = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValueOnce(first.promise);
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Three"], 2));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["One"]));
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);

    act(() => result.current.autosave.onParagraphs("Reasons", ["Two"]));
    act(() => result.current.autosave.onParagraphs("Reasons", ["Three"]));
    const { event } = blurFrom("Reasons");
    act(() => result.current.autosave.onGroupBlur(event));
    await tick(10_000);
    // Still one request out: the later words wait.
    expect(h.saveBlock).toHaveBeenCalledTimes(1);

    first.resolve(stored("Reasons", ["One"], 1));
    await settle();
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    // Only the latest words are sent, with the version the first save answered with.
    expect(h.saveBlock.mock.calls[1]).toEqual([
      HEARING,
      "Reasons",
      ["Three"],
      1,
    ]);
    await tick(10_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(result.current.autosave.unsaved).toBe(false);
  });

  it("saves two blocks one after the other, never together", async () => {
    const first = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValueOnce(first.promise);
    h.saveBlock.mockResolvedValueOnce(stored("Evidence", ["E"], 2));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["R"]));
    act(() => result.current.autosave.onParagraphs("Evidence", ["E"]));
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    first.resolve(stored("Reasons", ["R"], 1));
    await settle();
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls.map((call) => call[1])).toEqual([
      "Reasons",
      "Evidence",
    ]);
  });

  it("takes the answer as the page's document", async () => {
    const answer = stored("Reasons", ["Typed."], 1);
    h.saveBlock.mockResolvedValue(answer);
    const { result, apply } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    expect(apply).toHaveBeenCalledWith(answer);
    expect(result.current.held).toBe(answer);
  });
});

describe("a failed save", () => {
  it("keeps the words, says which block, and does not retry by itself", async () => {
    h.saveBlock.mockRejectedValue(refusal(0, "network"));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    expect(result.current.autosave.failure).toEqual({
      tag: "Reasons",
      label: "Reasons",
      kind: "failed",
    });
    expect(result.current.autosave.unsaved).toBe(true);
    expect(failureMessage(result.current.autosave.failure as SaveFailure)).toBe(
      "Your changes to “Reasons” haven't been saved. Your text is still here."
    );
    await tick(60_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("tries again on Try again, and the failure goes when it works", async () => {
    h.saveBlock.mockRejectedValueOnce(refusal(0, "network"));
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Typed."], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    await act(async () => {
      await result.current.autosave.retry();
    });
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls[1][2]).toEqual(["Typed."]);
    expect(result.current.autosave.failure).toBeNull();
    expect(result.current.autosave.unsaved).toBe(false);
  });

  it("tries again with the next edit", async () => {
    h.saveBlock.mockRejectedValueOnce(refusal(0, "network"));
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Typed more."], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed more."]));
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls[1][2]).toEqual(["Typed more."]);
    expect(result.current.autosave.failure).toBeNull();
  });

  it("says a 401 is being signed out", async () => {
    h.saveBlock.mockRejectedValue(refusal(401, "unauthorized"));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    expect(result.current.autosave.failure?.kind).toBe("signed_out");
    expect(failureMessage(result.current.autosave.failure as SaveFailure)).toBe(
      "You've been signed out. Your changes to “Reasons” haven't been saved."
    );
    expect(result.current.autosave.unsaved).toBe(true);
  });

  it("keeps the words when the decision was issued elsewhere, and does not take the issued document", async () => {
    h.saveBlock.mockRejectedValue(
      refusal(409, "decision_issued", issuedDocument())
    );
    const { result, apply } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    expect(result.current.autosave.failure?.kind).toBe("issued");
    expect(apply).not.toHaveBeenCalled();
    // A retry cannot work, so typing more does not start one by itself.
    act(() => result.current.autosave.onParagraphs("Reasons", ["More."]));
    await tick(10_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(result.current.autosave.unsaved).toBe(true);
  });

  it("flush says no when a block could not be saved", async () => {
    h.saveBlock.mockRejectedValue(refusal(500, "unknown"));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.autosave.flush();
    });
    expect(saved).toBe(false);
  });
});

describe("a conflict (the decision changed in another window)", () => {
  const theirs = () => stored("Reasons", ["Theirs."], 5);

  async function conflicted() {
    h.saveBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", theirs())
    );
    const page = mount();
    act(() => page.result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    await tick(2000);
    return page;
  }

  it("never overwrites and never discards: the block is flagged, the other window's decision is taken, nothing is resent", async () => {
    const { result, apply } = await conflicted();
    expect(result.current.autosave.conflicts).toEqual({
      Reasons: { tag: "Reasons", label: "Reasons" },
    });
    expect(result.current.autosave.unsaved).toBe(true);
    expect(apply).toHaveBeenCalledWith(theirs());
    // The judge goes on typing: still no save until a choice is made.
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine, more."]));
    const { event } = blurFrom("Reasons");
    act(() => result.current.autosave.onGroupBlur(event));
    await tick(10_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("Keep my version saves the words again against the new version", async () => {
    const { result } = await conflicted();
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Mine, more."], 6));
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine, more."]));
    await act(async () => {
      await result.current.autosave.keepMine("Reasons");
    });
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls[1]).toEqual([
      HEARING,
      "Reasons",
      ["Mine, more."],
      5,
    ]);
    expect(result.current.autosave.conflicts).toEqual({});
    expect(result.current.autosave.unsaved).toBe(false);
  });

  it("Keep my version stays in conflict when the decision changed again", async () => {
    const { result } = await conflicted();
    h.saveBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", stored("Reasons", ["Again."], 7))
    );
    await act(async () => {
      await result.current.autosave.keepMine("Reasons");
    });
    expect(Object.keys(result.current.autosave.conflicts)).toEqual(["Reasons"]);
    expect(result.current.autosave.unsaved).toBe(true);
  });

  it("Use the latest drops the words, draws the server's and saves nothing", async () => {
    const { result } = await conflicted();
    expect(result.current.autosave.redraw.Reasons).toBeUndefined();
    await act(async () => {
      await result.current.autosave.takeLatest("Reasons");
    });
    expect(result.current.autosave.redraw.Reasons).toBe(1);
    expect(result.current.autosave.conflicts).toEqual({});
    expect(result.current.autosave.unsaved).toBe(false);
    await tick(10_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("reads the decision when the refusal did not bring it, for Keep my version", async () => {
    h.saveBlock.mockRejectedValueOnce(refusal(409, "decision_changed"));
    const { result, apply } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    await tick(2000);
    expect(Object.keys(result.current.autosave.conflicts)).toEqual(["Reasons"]);
    h.getDecision.mockResolvedValue(theirs());
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Mine."], 6));
    await act(async () => {
      await result.current.autosave.keepMine("Reasons");
    });
    expect(h.getDecision).toHaveBeenCalledWith(HEARING);
    expect(apply).toHaveBeenCalledWith(theirs());
    expect(h.saveBlock.mock.calls[1][3]).toBe(5);
    expect(result.current.autosave.conflicts).toEqual({});
  });

  it("reads the decision when the refusal did not bring it, for Use the latest", async () => {
    h.saveBlock.mockRejectedValueOnce(refusal(409, "decision_changed"));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    await tick(2000);
    h.getDecision.mockResolvedValue(theirs());
    await act(async () => {
      await result.current.autosave.takeLatest("Reasons");
    });
    expect(h.getDecision).toHaveBeenCalledTimes(1);
    expect(result.current.autosave.redraw.Reasons).toBe(1);
    expect(result.current.autosave.conflicts).toEqual({});
  });

  it("keeps the notice and the words when the latest cannot be read", async () => {
    h.saveBlock.mockRejectedValueOnce(refusal(409, "decision_changed"));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    await tick(2000);
    h.getDecision.mockRejectedValue(refusal(0, "network"));
    await act(async () => {
      await result.current.autosave.takeLatest("Reasons");
    });
    expect(Object.keys(result.current.autosave.conflicts)).toEqual(["Reasons"]);
    expect(result.current.autosave.failure?.kind).toBe("failed");
    expect(result.current.autosave.redraw.Reasons).toBeUndefined();
  });

  it("flags another block the judge typed in when the other window changed it too", async () => {
    h.saveBlock.mockRejectedValueOnce(
      refusal(
        409,
        "decision_changed",
        stored("Evidence", ["Theirs on Evidence."], 5, theirs())
      )
    );
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    act(() =>
      result.current.autosave.onParagraphs("Evidence", ["Mine on Evidence."])
    );
    await tick(2000);
    expect(Object.keys(result.current.autosave.conflicts).sort()).toEqual([
      "Evidence",
      "Reasons",
    ]);
    await tick(10_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("does not flag a block the other window left alone: it is saved next", async () => {
    h.saveBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", theirs())
    );
    h.saveBlock.mockResolvedValueOnce(stored("Evidence", ["Mine on E."], 6));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    act(() => result.current.autosave.onParagraphs("Evidence", ["Mine on E."]));
    await tick(2000);
    expect(Object.keys(result.current.autosave.conflicts)).toEqual(["Reasons"]);
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls[1]).toEqual([
      HEARING,
      "Evidence",
      ["Mine on E."],
      5,
    ]);
  });
});

describe("the server's words arriving under unsaved text", () => {
  it("is a conflict when the words came from somewhere else", async () => {
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    act(() =>
      result.current.autosave.onServerValueChange("Reasons", ["Theirs."])
    );
    expect(Object.keys(result.current.autosave.conflicts)).toEqual(["Reasons"]);
    // The pending save is held.
    await tick(10_000);
    expect(h.saveBlock).not.toHaveBeenCalled();
  });

  it("is not one when it is the echo of our own save", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["One"], 1));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["One"]));
    await tick(2000);
    act(() => result.current.autosave.onParagraphs("Reasons", ["One two"]));
    act(() => result.current.autosave.onServerValueChange("Reasons", ["One"]));
    expect(result.current.autosave.conflicts).toEqual({});
  });

  it("is not one when only labels or marks changed: the words are as the judge started from", () => {
    const { result } = mount();
    const base = completeDocument().blocks.Reasons.paragraphs.map(
      (p) => p.text
    );
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    act(() => result.current.autosave.onServerValueChange("Reasons", base));
    expect(result.current.autosave.conflicts).toEqual({});
    expect(result.current.autosave.unsaved).toBe(true);
  });

  it("is not one for a block with nothing unsaved, or for the same words", () => {
    const { result } = mount();
    act(() =>
      result.current.autosave.onServerValueChange("Reasons", ["Theirs."])
    );
    act(() => result.current.autosave.onParagraphs("Reasons", ["Same."]));
    act(() =>
      result.current.autosave.onServerValueChange("Reasons", ["Same."])
    );
    expect(result.current.autosave.conflicts).toEqual({});
  });
});

describe("a save that finds nothing due (the pump)", () => {
  it("flush on a clean hook does not stop later edits from being saved", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 1));
    const { result } = mount();
    let saved: boolean | undefined;
    await act(async () => {
      saved = await result.current.autosave.flush();
    });
    expect(saved).toBe(true);
    expect(h.saveBlock).not.toHaveBeenCalled();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
  });

  it("retry and flush while the only unsaved block is in conflict leave Keep my version able to save", async () => {
    h.saveBlock.mockRejectedValueOnce(
      refusal(409, "decision_changed", stored("Reasons", ["Theirs."], 5))
    );
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    await tick(2000);
    expect(Object.keys(result.current.autosave.conflicts)).toEqual(["Reasons"]);
    // Nothing is due (the block is in conflict): these must not wedge the machine.
    await act(async () => {
      await result.current.autosave.retry();
    });
    await act(async () => {
      expect(await result.current.autosave.flush()).toBe(false);
    });
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Mine."], 6));
    await act(async () => {
      await result.current.autosave.keepMine("Reasons");
    });
    expect(h.saveBlock).toHaveBeenCalledTimes(2);
    expect(h.saveBlock.mock.calls[1]).toEqual([
      HEARING,
      "Reasons",
      ["Mine."],
      5,
    ]);
    expect(result.current.autosave.conflicts).toEqual({});
    // And ordinary typing still saves afterwards.
    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Mine, again."], 7));
    act(() =>
      result.current.autosave.onParagraphs("Reasons", ["Mine, again."])
    );
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(3);
  });
});

describe("blur while a save is in flight", () => {
  it("does not store the same words twice", async () => {
    const first = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValueOnce(first.promise);
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    // Focus leaves the block while the request is out: the block reports the same words again.
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    const { event } = blurFrom("Reasons");
    act(() => result.current.autosave.onGroupBlur(event));
    await act(async () => {
      first.resolve(stored("Reasons", ["Typed."], 1));
    });
    await tick(10_000);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(result.current.autosave.unsaved).toBe(false);
  });
});

describe("a change of hearing within one hook", () => {
  it("saves the old hearing's words against the old version and never applies them to the new one", async () => {
    const OTHER = FIXTURE_HEARING_IDS.incomplete;
    const apply = vi.fn();
    const old = stored("Reasons", ["Earlier."], 3);
    const later = incompleteDocument();
    later.version = 9;
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 4));
    const { result, rerender } = renderHook(
      ({ id, doc }: { id: string; doc: DecisionDocument }) =>
        useAutosave({ hearingId: id, document: doc, apply }),
      { initialProps: { id: HEARING as string, doc: old } }
    );
    act(() => result.current.onParagraphs("Reasons", ["Typed."]));
    rerender({ id: OTHER, doc: later });
    await settle();
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(h.saveBlock).toHaveBeenCalledWith(HEARING, "Reasons", ["Typed."], 3);
    expect(apply).not.toHaveBeenCalled();
    expect(result.current.unsaved).toBe(false);
    // The new hearing saves with its own version.
    h.saveBlock.mockResolvedValue(stored("Reasons", ["New."], 10));
    act(() => result.current.onParagraphs("Reasons", ["New."]));
    await tick(2000);
    expect(h.saveBlock).toHaveBeenLastCalledWith(OTHER, "Reasons", ["New."], 9);
  });
});

describe("the leave guard", () => {
  function beforeUnload() {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it("asks before the tab is closed while words are unsaved, and not otherwise", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 1));
    const { result } = mount();
    expect(beforeUnload()).toBe(false);
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    expect(beforeUnload()).toBe(true);
    await tick(2000);
    expect(beforeUnload()).toBe(false);
  });

  it("does not ask for an edit that changed nothing", () => {
    const { result } = mount();
    const { event } = blurFrom("Reasons");
    act(() => result.current.autosave.onGroupBlur(event));
    expect(beforeUnload()).toBe(false);
  });

  it("still asks while a save has failed", async () => {
    h.saveBlock.mockRejectedValue(refusal(0, "network"));
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await tick(2000);
    expect(beforeUnload()).toBe(true);
  });

  function clickLink(href: string) {
    const link = document.createElement("a");
    link.href = href;
    document.body.append(link);
    fireEvent.click(link);
  }

  it("saves first and then goes on when a link in the app is followed", async () => {
    const answer = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValue(answer.promise);
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    clickLink("/hearing/abc/notes");
    await settle();
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    // Not yet: the save is awaited.
    expect(h.push).not.toHaveBeenCalled();
    answer.resolve(stored("Reasons", ["Typed."], 1));
    await settle();
    expect(h.push).toHaveBeenCalledWith("/hearing/abc/notes");
  });

  it("asks when that save fails, and stays when the judge says stay", async () => {
    h.saveBlock.mockRejectedValue(refusal(0, "network"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { result } = mount();
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    clickLink("/hearing/abc/notes");
    await settle();
    expect(confirm).toHaveBeenCalledWith(LEAVE_MESSAGE);
    expect(h.push).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    clickLink("/hearing/abc/notes");
    await settle();
    expect(h.push).toHaveBeenCalledWith("/hearing/abc/notes");
    confirm.mockRestore();
  });
});

describe("a save's answer that is older than what the page holds (DIAAT-545)", () => {
  it("goes on from the newer version the page kept, so the next save is not refused", async () => {
    let hold: (next: DecisionDocument) => void = () => undefined;
    const view = renderHook(() => {
      const [held, setHeld] = useState<DecisionDocument | null>({
        ...completeDocument(),
        state: "draft",
        version: 5,
      });
      // The workspace's apply: an older document than the one held is not taken.
      const take = useCallback((next: DecisionDocument) => {
        setHeld((now) =>
          now && (next.version ?? -1) < (now.version ?? -1) ? now : next
        );
      }, []);
      hold = take;
      return useAutosave({ hearingId: HEARING, document: held, apply: take });
    });
    const slow = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValueOnce(slow.promise);
    act(() => view.result.current.onParagraphs("Reasons", ["First."]));
    await tick(AUTOSAVE_DELAY_MS);
    expect(h.saveBlock).toHaveBeenLastCalledWith(
      HEARING,
      "Reasons",
      ["First."],
      5
    );

    // A quote from Ask is answered first (version 7); the save's own answer (version 6) after it.
    act(() => hold({ ...stored("Reasons", ["First."], 7), quotes: [] }));
    await act(async () => slow.resolve(stored("Reasons", ["First."], 6)));

    h.saveBlock.mockResolvedValueOnce(stored("Reasons", ["Second."], 8));
    act(() => view.result.current.onParagraphs("Reasons", ["Second."]));
    await tick(AUTOSAVE_DELAY_MS);
    expect(h.saveBlock).toHaveBeenLastCalledWith(
      HEARING,
      "Reasons",
      ["Second."],
      7
    );
  });
});

describe("a save's answer older than a decision with other words in that box", () => {
  it("keeps the words waiting, in conflict with the newer ones, and never takes them as saved", async () => {
    let hold: (next: DecisionDocument) => void = () => undefined;
    const view = renderHook(() => {
      const [held, setHeld] = useState<DecisionDocument | null>({
        ...completeDocument(),
        state: "draft",
        version: 5,
      });
      const take = useCallback((next: DecisionDocument) => {
        setHeld((now) =>
          now && (next.version ?? -1) < (now.version ?? -1) ? now : next
        );
      }, []);
      hold = take;
      return useAutosave({ hearingId: HEARING, document: held, apply: take });
    });
    const slow = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValueOnce(slow.promise);
    act(() => view.result.current.onParagraphs("Reasons", ["Mine."]));
    await tick(AUTOSAVE_DELAY_MS);

    // Another tab's save of the same box is answered first (version 7); this save's answer (6) after it.
    act(() => hold(stored("Reasons", ["Theirs."], 7)));
    await act(async () => slow.resolve(stored("Reasons", ["Mine."], 6)));

    expect(Object.keys(view.result.current.conflicts)).toEqual(["Reasons"]);
    expect(view.result.current.unsaved).toBe(true);
  });
});

describe("a reset's answer older than a decision with other words in that box", () => {
  it("keeps what was typed during the reset waiting, in conflict with the newer words", async () => {
    let hold: (next: DecisionDocument) => void = () => undefined;
    const view = renderHook(() => {
      const [held, setHeld] = useState<DecisionDocument | null>({
        ...completeDocument(),
        state: "draft",
        version: 5,
      });
      const take = useCallback((next: DecisionDocument) => {
        setHeld((now) =>
          now && (next.version ?? -1) < (now.version ?? -1) ? now : next
        );
      }, []);
      hold = take;
      return useAutosave({ hearingId: HEARING, document: held, apply: take });
    });
    const slow = deferred<DecisionDocument>();
    h.resetBlock.mockReturnValueOnce(slow.promise);
    let reset!: Promise<boolean>;
    act(() => {
      reset = view.result.current.resetEdit("Reasons");
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(h.resetBlock).toHaveBeenCalled();
    // Typed while the reset was out; meanwhile another tab's save of the box is answered (version 7).
    act(() => view.result.current.onParagraphs("Reasons", ["Typed."]));
    act(() => hold(stored("Reasons", ["Theirs."], 7)));
    await act(async () =>
      slow.resolve(stored("Reasons", ["From the notes."], 6))
    );
    await act(async () => {
      await reset;
    });

    expect(Object.keys(view.result.current.conflicts)).toEqual(["Reasons"]);
    await tick(AUTOSAVE_DELAY_MS + 100);
    expect(h.saveBlock).not.toHaveBeenCalled(); // never saved over "Theirs." unasked
  });
});

describe("late answers whose waiting words already match the newer decision", () => {
  function harness() {
    let hold: (next: DecisionDocument) => void = () => undefined;
    const view = renderHook(() => {
      const [held, setHeld] = useState<DecisionDocument | null>({
        ...completeDocument(),
        state: "draft",
        version: 5,
      });
      const take = useCallback((next: DecisionDocument) => {
        setHeld((now) =>
          now && (next.version ?? -1) < (now.version ?? -1) ? now : next
        );
      }, []);
      hold = take;
      return useAutosave({ hearingId: HEARING, document: held, apply: take });
    });
    return { view, hold: (next: DecisionDocument) => hold(next) };
  }

  it("a late reset: no conflict and nothing saved when what was typed is the newer words", async () => {
    const { view, hold } = harness();
    const slow = deferred<DecisionDocument>();
    h.resetBlock.mockReturnValueOnce(slow.promise);
    let reset!: Promise<boolean>;
    act(() => {
      reset = view.result.current.resetEdit("Reasons");
    });
    await act(async () => {
      await Promise.resolve();
    });
    act(() => view.result.current.onParagraphs("Reasons", ["Theirs."]));
    act(() => hold(stored("Reasons", ["Theirs."], 7)));
    await act(async () =>
      slow.resolve(stored("Reasons", ["From the notes."], 6))
    );
    await act(async () => {
      await reset;
    });

    expect(view.result.current.conflicts).toEqual({});
    await tick(AUTOSAVE_DELAY_MS + 100);
    expect(h.saveBlock).not.toHaveBeenCalled();
    expect(view.result.current.unsaved).toBe(false);
  });

  it("a late save: no conflict when what was typed meanwhile is the newer decision's words", async () => {
    const { view, hold } = harness();
    const slow = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValueOnce(slow.promise);
    act(() => view.result.current.onParagraphs("Reasons", ["First."]));
    await tick(AUTOSAVE_DELAY_MS);
    // While "First." is out, the judge types what another tab has just saved (version 7).
    act(() => view.result.current.onParagraphs("Reasons", ["Theirs."]));
    act(() => hold(stored("Reasons", ["Theirs."], 7)));
    await act(async () => slow.resolve(stored("Reasons", ["First."], 6)));

    expect(view.result.current.conflicts).toEqual({});
    await tick(AUTOSAVE_DELAY_MS + 100);
    expect(h.saveBlock).toHaveBeenCalledTimes(1); // nothing more to save
    expect(view.result.current.unsaved).toBe(false);
  });
});

describe("hold (DIAAT-545)", () => {
  it("starts no save while an operation holds them, and saves what waited when it ends", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed meanwhile."], 2));
    const { result } = mount({
      ...completeDocument(),
      state: "draft",
      version: 1,
    });
    const quote = deferred<string>();
    let held!: Promise<string>;
    act(() => {
      held = result.current.autosave.hold(() => quote.promise);
    });
    act(() =>
      result.current.autosave.onParagraphs("Reasons", ["Typed meanwhile."])
    );
    await tick(AUTOSAVE_DELAY_MS + 100);
    expect(h.saveBlock).not.toHaveBeenCalled();

    await act(async () => {
      quote.resolve("quoted");
      await held;
    });
    await settle();

    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(h.saveBlock).toHaveBeenLastCalledWith(
      HEARING,
      "Reasons",
      ["Typed meanwhile."],
      1
    );
  });
});

describe("hold: what waits behind it (DIAAT-545)", () => {
  it("a save asked for while a quote is out waits for it, then saves with the quote's version", async () => {
    const save = deferred<DecisionDocument>();
    h.saveBlock.mockReturnValue(save.promise);
    const { result } = mount({
      ...completeDocument(),
      state: "draft",
      version: 2,
    });
    const quote = deferred<DecisionDocument>();
    let held!: Promise<DecisionDocument>;
    act(() => {
      held = result.current.autosave.hold(() => quote.promise);
    });
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    let flushed: boolean | undefined;
    let flushing!: Promise<boolean>;
    act(() => {
      flushing = result.current.autosave.flush().then((ok) => {
        flushed = ok;
        return ok;
      });
    });
    await settle();
    expect(h.saveBlock).not.toHaveBeenCalled();
    expect(flushed).toBeUndefined();

    await act(async () => {
      quote.resolve({ ...completeDocument(), state: "draft", version: 3 });
      await held;
    });
    await settle();
    // The save the quote held back is out: the flush waits for it, not only for the quote.
    expect(flushed).toBeUndefined();
    await act(async () => {
      save.resolve(stored("Reasons", ["Typed."], 4));
      await flushing;
    });

    expect(flushed).toBe(true);
    expect(h.saveBlock).toHaveBeenCalledTimes(1);
    expect(h.saveBlock).toHaveBeenLastCalledWith(
      HEARING,
      "Reasons",
      ["Typed."],
      3
    );
  });
});

describe("hold: a quote's answer and the words waiting (DIAAT-545)", () => {
  it("a box the quote changed under words not saved yet is a conflict, not saved over", async () => {
    const { result } = mount({
      ...completeDocument(),
      state: "draft",
      version: 2,
    });
    const quote = deferred<DecisionDocument>();
    let held!: Promise<DecisionDocument>;
    act(() => {
      held = result.current.autosave.hold(() => quote.promise);
    });
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    await act(async () => {
      quote.resolve(stored("Reasons", ["Theirs, with the quote."], 3));
      await held;
    });
    await tick(AUTOSAVE_DELAY_MS + 100);

    expect(h.saveBlock).not.toHaveBeenCalled();
    expect(Object.keys(result.current.autosave.conflicts)).toEqual(["Reasons"]);
  });

  it("an operation that throws at once lets the turn go: a flush after it does not wait for ever", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 3));
    const { result } = mount({
      ...completeDocument(),
      state: "draft",
      version: 2,
    });
    await expect(
      result.current.autosave.hold(() => {
        throw new Error("no");
      })
    ).rejects.toThrow("no");
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.autosave.flush();
    });
    expect(ok).toBe(true);
  });
});

describe("hold: an operation that got no answer", () => {
  const noAnswer = () =>
    new DecisionError({ status: 0, code: "timeout", message: "no answer" });

  it("reads the decision before the waiting words go, so they are sent with its token, not the old one", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Typed."], 4));
    // The quote was done on the server (version 3), but its answer never came.
    h.getDecision.mockResolvedValue({
      ...completeDocument(),
      state: "draft",
      version: 3,
    });
    const { result } = mount({
      ...completeDocument(),
      state: "draft",
      version: 2,
    });
    const quote = deferred<DecisionDocument>();
    let held!: Promise<DecisionDocument>;
    act(() => {
      held = result.current.autosave.hold(() => quote.promise);
      held.catch(() => undefined);
    });
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await act(async () => quote.reject(noAnswer()));
    await tick(AUTOSAVE_DELAY_MS + 100);

    expect(h.getDecision).toHaveBeenCalledTimes(1);
    expect(h.saveBlock).toHaveBeenLastCalledWith(
      HEARING,
      "Reasons",
      ["Typed."],
      3
    );
    expect(result.current.autosave.conflicts).toEqual({});
  });

  it("keeps the waiting words, unsent, when the decision cannot be read either", async () => {
    h.getDecision.mockRejectedValue(noAnswer());
    const { result } = mount({
      ...completeDocument(),
      state: "draft",
      version: 2,
    });
    const quote = deferred<DecisionDocument>();
    let held!: Promise<DecisionDocument>;
    act(() => {
      held = result.current.autosave.hold(() => quote.promise);
      held.catch(() => undefined);
    });
    act(() => result.current.autosave.onParagraphs("Reasons", ["Typed."]));
    await act(async () => quote.reject(noAnswer()));
    await tick(AUTOSAVE_DELAY_MS + 100);

    expect(h.saveBlock).not.toHaveBeenCalled();
    expect(result.current.autosave.unsaved).toBe(true);
    expect(result.current.autosave.failure).not.toBeNull();
  });
});

describe("hold: measured against the newest decision (DIAAT-545)", () => {
  it("no false conflict when the page already holds a newer decision than the quote's answer", async () => {
    h.saveBlock.mockResolvedValue(stored("Reasons", ["Mine."], 8));
    const newer = stored("Reasons", ["The words now."], 7);
    const { result, rerender } = mount(newer);
    rerender({ doc: newer });
    const quote = deferred<DecisionDocument>();
    let held!: Promise<DecisionDocument>;
    act(() => {
      held = result.current.autosave.hold(() => quote.promise);
    });
    act(() => result.current.autosave.onParagraphs("Reasons", ["Mine."]));
    await act(async () => {
      quote.resolve(stored("Reasons", ["Older words, with a quote."], 6));
      await held;
    });
    await tick(AUTOSAVE_DELAY_MS + 100);

    expect(result.current.autosave.conflicts).toEqual({});
    expect(h.saveBlock).toHaveBeenLastCalledWith(
      HEARING,
      "Reasons",
      ["Mine."],
      7
    );
  });
});

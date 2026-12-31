import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-539, DIAAT-562: the loading hook. The client is replaced by calls the test answers by hand,
// so the order of requests and answers is exactly what the test says.

const api = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
}));
vi.mock("@/lib/decision/api", () => api);

import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument, DecisionSource } from "@/lib/decision/types";
import { PREVIEW_DEBOUNCE_MS, useDecision } from "@/lib/decision/use-decision";
import { nextStep } from "@/lib/step";
import {
  completeDocument,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";

const HEARING = "7a1e0000-0000-4000-8000-000000000001";
const OTHER = "7a1e0000-0000-4000-8000-000000000002";

interface Pending<T> {
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}
/** A call the test answers when it chooses. */
function deferred<T>(): { promise: Promise<T> } & Pending<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const refusal = (status: number, code: string) =>
  new DecisionError({ status, code, message: `refused: ${code}` });

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  api.getDecision.mockReset();
  api.previewDecision.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  setVisibility("visible");
});

const hearing = (hearingId: string): DecisionSource => ({
  kind: "hearing",
  hearingId,
});
const draft = (appellant: string): DecisionSource => ({
  kind: "draft",
  inputs: { template_id: "t-1", values: { Appellant: appellant } },
});

describe("a hearing's decision", () => {
  it("loads, and says so while it does", async () => {
    const read = deferred<DecisionDocument>();
    api.getDecision.mockReturnValue(read.promise);
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    expect(result.current).toMatchObject({
      phase: "loading",
      document: null,
      error: null,
    });
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledWith(HEARING));
    read.resolve(completeDocument());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.document).toEqual(completeDocument());
    expect(api.getDecision).toHaveBeenCalledTimes(1);
    expect(api.previewDecision).not.toHaveBeenCalled();
  });

  it("is idle, and asks for nothing, with no source", () => {
    const { result } = renderHook(() => useDecision(null));
    expect(result.current).toMatchObject({
      phase: "idle",
      document: null,
      error: null,
    });
    expect(api.getDecision).not.toHaveBeenCalled();
    expect(api.previewDecision).not.toHaveBeenCalled();
  });

  it("a failed first read is an error with the refusal, and a refresh can recover", async () => {
    api.getDecision.mockRejectedValueOnce(
      refusal(404, "template_not_available")
    );
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("error"));
    expect(result.current.error).toMatchObject({
      status: 404,
      code: "template_not_available",
    });
    expect(result.current.document).toBeNull();

    api.getDecision.mockResolvedValueOnce(completeDocument());
    await act(() => result.current.refresh());
    expect(result.current).toMatchObject({ phase: "ready", error: null });
    expect(result.current.document).toEqual(completeDocument());
  });

  it("a failed read leaves the document the page holds (AC-X15)", async () => {
    api.getDecision.mockResolvedValueOnce(completeDocument());
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));

    api.getDecision.mockRejectedValueOnce(refusal(0, "network"));
    await act(() => result.current.refresh());
    expect(result.current.phase).toBe("error");
    expect(result.current.error?.code).toBe("network");
    expect(result.current.document).toEqual(completeDocument());
  });

  it("a read while the document is held does not go back to loading", async () => {
    api.getDecision.mockResolvedValueOnce(completeDocument());
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const again = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(again.promise);
    let done!: Promise<boolean>;
    act(() => {
      done = result.current.refresh();
    });
    expect(result.current.phase).toBe("ready");
    expect(result.current.document).not.toBeNull();
    again.resolve(issuedDocument());
    await act(() => done);
    expect(result.current.document?.state).toBe("issued");
  });

  it("latest() is the document a read has just answered with, as soon as refresh() resolves (decision-13b)", async () => {
    api.getDecision.mockResolvedValueOnce(incompleteDocument());
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.latest()?.gaps).toHaveLength(3);
    api.getDecision.mockResolvedValueOnce(completeDocument());
    // Not inside `act`: the answer is read straight after the promise, before any render.
    await result.current.refresh();
    expect(result.current.latest()?.gaps).toHaveLength(0);
  });

  it("refresh() while a read is already out waits for the follow-up read, so latest() has the newer document", async () => {
    // The read out was asked for before the change refresh() is called for; its answer is the old one.
    const first = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(1));
    const followUp = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(followUp.promise);
    let settled: boolean | null = null;
    let refreshed!: Promise<boolean>;
    act(() => {
      refreshed = result.current.refresh().then((ok) => {
        settled = ok;
        return ok;
      });
    });
    // The read out answers (the old count): refresh() has not resolved, the follow-up is out.
    await act(async () => first.resolve(incompleteDocument()));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(2));
    expect(settled).toBeNull();
    expect(result.current.latest()?.gaps).toHaveLength(3);
    await act(async () => followUp.resolve(completeDocument()));
    expect(await refreshed).toBe(true);
    expect(result.current.latest()?.gaps).toHaveLength(0);
  });

  it("refreshAfter(step) waits for a read out that started after the step, and asks for no other", async () => {
    const step = nextStep(); // a save landed, then a read started
    const first = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(1));
    let refreshed!: Promise<boolean>;
    act(() => {
      refreshed = result.current.refreshAfter(step);
    });
    await act(async () => first.resolve(completeDocument()));
    expect(await refreshed).toBe(true);
    expect(api.getDecision).toHaveBeenCalledTimes(1);
    // Once it has finished, it still has the change: nothing more is asked.
    expect(await act(() => result.current.refreshAfter(step))).toBe(true);
    expect(api.getDecision).toHaveBeenCalledTimes(1);
  });

  it("refreshAfter(step) reads again when a write's document dropped the read that started after the step", async () => {
    const first = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    const step = nextStep(); // a save landed, then the read started
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(1));
    let refreshed!: Promise<boolean>;
    act(() => {
      refreshed = result.current.refreshAfter(step);
    });
    // A decision write answers while the read is out: its document is taken and the read's is not.
    act(() => result.current.apply({ ...incompleteDocument(), version: 5 }));
    api.getDecision.mockResolvedValueOnce({
      ...completeDocument(),
      version: 5,
    });
    await act(async () => first.resolve(incompleteDocument()));
    expect(await refreshed).toBe(true);
    expect(api.getDecision).toHaveBeenCalledTimes(2);
    expect(result.current.latest()?.gaps).toHaveLength(0);
  });

  it("refreshAfter(step) reads again when a write's document drops the follow-up read it asked for", async () => {
    const first = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(1));
    const step = nextStep(); // a save landed while the first read is out
    const followUp = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(followUp.promise);
    let refreshed!: Promise<boolean>;
    act(() => {
      refreshed = result.current.refreshAfter(step);
    });
    await act(async () => first.resolve(incompleteDocument()));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(2));
    // A decision write answers during the follow-up: its document is taken and the follow-up's is not.
    act(() => result.current.apply({ ...incompleteDocument(), version: 5 }));
    api.getDecision.mockResolvedValueOnce({
      ...completeDocument(),
      version: 5,
    });
    await act(async () => followUp.resolve(incompleteDocument()));
    expect(await refreshed).toBe(true);
    expect(api.getDecision).toHaveBeenCalledTimes(3);
    expect(result.current.latest()?.gaps).toHaveLength(0);
  });

  it("refreshAfter(step) gives up, false, when writes keep dropping the reads", async () => {
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    api.getDecision.mockResolvedValue(incompleteDocument());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const step = nextStep();
    let version = 10;
    api.getDecision.mockImplementation(async () => {
      // Each read is dropped by a write that answers while it is out.
      result.current.apply({ ...incompleteDocument(), version: version++ });
      return incompleteDocument();
    });
    expect(await act(() => result.current.refreshAfter(step))).toBe(false);
  });

  it("refreshAfter(step) gives up when saves keep queuing follow-ups while writes drop every read", async () => {
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    api.getDecision.mockResolvedValue(incompleteDocument());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const step = nextStep();
    let version = 10;
    let reads = 0;
    api.getDecision.mockImplementation(async () => {
      // Another save asks for a read while this one is out (so the reading does not end while the
      // saves go on), and a write answers meanwhile and drops this read. The saves stop after ten.
      reads += 1;
      await Promise.resolve(); // the read is out
      if (reads < 10) void result.current.refresh();
      result.current.apply({ ...incompleteDocument(), version: version++ });
      return incompleteDocument();
    });
    let readsWhenDone = 0;
    const gaveUp = await act(() =>
      result.current.refreshAfter(step).then((ok) => {
        readsWhenDone = reads;
        return ok;
      })
    );
    expect(gaveUp).toBe(false);
    // It gave up after three reads (a fourth already asked for), while the saves still kept the
    // reading going: it counted reads, not the reading.
    expect(readsWhenDone).toBeLessThan(10);
  });

  it("refreshAfter(step) is false when the hearing changes: another hearing's read does not count", async () => {
    const first = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(first.promise);
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useDecision(hearing(id)),
      { initialProps: { id: HEARING } }
    );
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(1));
    const step = nextStep(); // a save landed after the read started
    let refreshed!: Promise<boolean>;
    act(() => {
      refreshed = result.current.refreshAfter(step);
    });
    api.getDecision.mockResolvedValue(completeDocument());
    rerender({ id: OTHER });
    await act(async () => first.resolve(incompleteDocument()));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledWith(OTHER));
    expect(await refreshed).toBe(false);
  });

  it("refreshAfter(step) reads again for a change after the read out started", async () => {
    const first = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(1));
    const step = nextStep(); // a save landed after the read started
    api.getDecision.mockResolvedValueOnce(completeDocument());
    let refreshed!: Promise<boolean>;
    act(() => {
      refreshed = result.current.refreshAfter(step);
    });
    await act(async () => first.resolve(incompleteDocument()));
    expect(await refreshed).toBe(true);
    expect(api.getDecision).toHaveBeenCalledTimes(2);
    expect(result.current.latest()?.gaps).toHaveLength(0);
  });

  it("refresh() resolves false when the read it waited for failed", async () => {
    api.getDecision.mockResolvedValueOnce(incompleteDocument());
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    api.getDecision.mockRejectedValueOnce(refusal(0, "network"));
    expect(await act(() => result.current.refresh())).toBe(false);
    api.getDecision.mockResolvedValueOnce(completeDocument());
    expect(await act(() => result.current.refresh())).toBe(true);
  });

  it("404 decision_tab_off is the quiet not-available state: no error", async () => {
    api.getDecision.mockRejectedValueOnce(refusal(404, "decision_tab_off"));
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("unavailable"));
    expect(result.current.error).toBeNull();
    expect(result.current.document).toBeNull();
  });

  it("an error that is not a DecisionError is still one", async () => {
    api.getDecision.mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("error"));
    expect(result.current.error).toBeInstanceOf(DecisionError);
    expect(result.current.error?.message).not.toContain("boom");
  });

  it("the same hearing in a new object is not read again", async () => {
    api.getDecision.mockResolvedValue(completeDocument());
    const { result, rerender } = renderHook(
      ({ id }) => useDecision(hearing(id)),
      { initialProps: { id: HEARING } }
    );
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    rerender({ id: HEARING });
    rerender({ id: HEARING });
    expect(api.getDecision).toHaveBeenCalledTimes(1);
  });

  it("another hearing starts over, and the first one's late answer is dropped", async () => {
    const first = deferred<DecisionDocument>();
    const second = deferred<DecisionDocument>();
    api.getDecision
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result, rerender } = renderHook(
      ({ id }) => useDecision(hearing(id)),
      { initialProps: { id: HEARING } }
    );
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(1));
    rerender({ id: OTHER });
    // One request in flight: the second waits for the first to answer.
    expect(api.getDecision).toHaveBeenCalledTimes(1);
    first.resolve(completeDocument());
    await waitFor(() => expect(api.getDecision).toHaveBeenCalledTimes(2));
    expect(api.getDecision).toHaveBeenLastCalledWith(OTHER);
    expect(result.current.document).toBeNull();
    second.resolve(issuedDocument());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.document?.state).toBe("issued");
  });

  it("reads again when the tab becomes visible, and not when it is hidden", async () => {
    api.getDecision.mockResolvedValue(completeDocument());
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(api.getDecision).toHaveBeenCalledTimes(1);
    act(() => setVisibility("hidden"));
    expect(api.getDecision).toHaveBeenCalledTimes(1);
    api.getDecision.mockResolvedValue(issuedDocument());
    act(() => setVisibility("visible"));
    await waitFor(() => expect(result.current.document?.state).toBe("issued"));
    expect(api.getDecision).toHaveBeenCalledTimes(2);
  });

  it("does not listen for the tab when nothing is asked", () => {
    renderHook(() => useDecision(null));
    act(() => setVisibility("visible"));
    expect(api.getDecision).not.toHaveBeenCalled();
  });

  it("an answer after unmount is dropped", async () => {
    const read = deferred<DecisionDocument>();
    api.getDecision.mockReturnValue(read.promise);
    const { result, unmount } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalled());
    unmount();
    read.resolve(completeDocument());
    await Promise.resolve();
    expect(result.current.document).toBeNull();
    expect(result.current.phase).toBe("loading");
  });

  it("a failure after unmount is dropped too", async () => {
    const read = deferred<DecisionDocument>();
    api.getDecision.mockReturnValue(read.promise);
    const { result, unmount } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(api.getDecision).toHaveBeenCalled());
    unmount();
    read.reject(refusal(500, "unknown"));
    await Promise.resolve();
    expect(result.current.error).toBeNull();
  });
});

describe("apply", () => {
  it("takes the document a write answered with", async () => {
    api.getDecision.mockResolvedValueOnce(completeDocument());
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    act(() => result.current.apply(issuedDocument()));
    expect(result.current.document?.state).toBe("issued");
    expect(result.current).toMatchObject({ phase: "ready", error: null });
  });

  it("clears an error, and works before any read has answered", async () => {
    api.getDecision.mockRejectedValueOnce(refusal(500, "unknown"));
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("error"));
    act(() => result.current.apply(completeDocument()));
    expect(result.current).toMatchObject({ phase: "ready", error: null });
  });

  it("a read that was out before it cannot put an older decision over it", async () => {
    api.getDecision.mockResolvedValueOnce(completeDocument());
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));

    const slow = deferred<DecisionDocument>();
    api.getDecision.mockReturnValueOnce(slow.promise);
    let done!: Promise<boolean>;
    act(() => {
      done = result.current.refresh();
    });
    act(() => result.current.apply(issuedDocument()));
    slow.resolve(completeDocument());
    await act(() => done);
    expect(result.current.document?.state).toBe("issued");
  });
});

describe("apply, out of order (DIAAT-545)", () => {
  it("never takes a document older than the one it holds", async () => {
    api.getDecision.mockResolvedValueOnce({
      ...completeDocument(),
      version: 5,
    });
    const { result } = renderHook(() => useDecision(hearing(HEARING)));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    act(() => result.current.apply({ ...issuedDocument(), version: 7 }));
    act(() => result.current.apply({ ...completeDocument(), version: 6 }));
    expect(result.current.document?.state).toBe("issued");
    expect(result.current.document?.version).toBe(7);
  });
});

describe("a draft's preview", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("is asked for at once the first time, with the inputs", async () => {
    api.previewDecision.mockResolvedValue(incompleteDocument());
    const { result } = renderHook(() => useDecision(draft("")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(1);
    expect(api.previewDecision).toHaveBeenCalledWith({
      template_id: "t-1",
      values: { Appellant: "" },
    });
    expect(api.getDecision).not.toHaveBeenCalled();
    expect(result.current.phase).toBe("ready");
    expect(result.current.document).toEqual(incompleteDocument());
  });

  it("waits 600 ms after the last change, and asks once for the latest inputs", async () => {
    api.previewDecision.mockResolvedValue(completeDocument());
    const { result, rerender } = renderHook(
      ({ name }) => useDecision(draft(name)),
      { initialProps: { name: "A" } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(1);

    rerender({ name: "Am" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    rerender({ name: "Ama" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    rerender({ name: "Amar" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS - 1);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(2);
    expect(api.previewDecision).toHaveBeenLastCalledWith({
      template_id: "t-1",
      values: { Appellant: "Amar" },
    });
    expect(result.current.phase).toBe("ready");
  });

  it("inputs equal to the last ones, in a new object, ask for nothing", async () => {
    api.previewDecision.mockResolvedValue(completeDocument());
    const { rerender } = renderHook(({ name }) => useDecision(draft(name)), {
      initialProps: { name: "A" },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    rerender({ name: "A" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(1);
  });

  it("keeps one request in flight and the latest wins: a change made while one is out is asked for when it answers", async () => {
    const first = deferred<DecisionDocument>();
    const second = deferred<DecisionDocument>();
    api.previewDecision
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result, rerender } = renderHook(
      ({ name }) => useDecision(draft(name)),
      { initialProps: { name: "A" } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(1);

    rerender({ name: "B" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS);
    });
    // The first is still out: the second is not sent yet.
    expect(api.previewDecision).toHaveBeenCalledTimes(1);

    // The stale answer (for "A") is ignored.
    await act(async () => {
      first.resolve(incompleteDocument());
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(2);
    expect(api.previewDecision).toHaveBeenLastCalledWith({
      template_id: "t-1",
      values: { Appellant: "B" },
    });
    expect(result.current.document).toBeNull();
    expect(result.current.phase).toBe("loading");

    await act(async () => {
      second.resolve(completeDocument());
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.document).toEqual(completeDocument());
    expect(result.current.phase).toBe("ready");
  });

  it("a stale answer is ignored even when nothing newer is waiting to be sent", async () => {
    // A is out; the inputs go to B and back to A: the answer for A is A's, and is taken.
    const first = deferred<DecisionDocument>();
    api.previewDecision
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(completeDocument());
    const { result, rerender } = renderHook(
      ({ name }) => useDecision(draft(name)),
      { initialProps: { name: "A" } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    rerender({ name: "B" });
    rerender({ name: "A" });
    await act(async () => {
      first.resolve(completeDocument());
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.document).toEqual(completeDocument());
  });

  it("a failed preview leaves the last good document and says why (AC-X15)", async () => {
    api.previewDecision.mockResolvedValueOnce(completeDocument());
    const { result, rerender } = renderHook(
      ({ name }) => useDecision(draft(name)),
      { initialProps: { name: "A" } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    api.previewDecision.mockRejectedValueOnce(
      refusal(400, "template_values_invalid")
    );
    rerender({ name: "B" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS);
    });
    expect(result.current.phase).toBe("error");
    expect(result.current.error?.code).toBe("template_values_invalid");
    expect(result.current.document).toEqual(completeDocument());
  });

  it("refresh asks at once, without waiting out the debounce", async () => {
    api.previewDecision.mockResolvedValue(completeDocument());
    const { result, rerender } = renderHook(
      ({ name }) => useDecision(draft(name)),
      { initialProps: { name: "A" } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    rerender({ name: "B" });
    await act(async () => {
      await result.current.refresh();
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(2);
    // The timer that was pending is gone: no third request.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS * 2);
    });
    expect(api.previewDecision).toHaveBeenCalledTimes(2);
  });

  it("an unmount cancels the pending ask and drops a late answer", async () => {
    api.previewDecision.mockResolvedValue(completeDocument());
    const { rerender, unmount } = renderHook(
      ({ name }) => useDecision(draft(name)),
      { initialProps: { name: "A" } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    rerender({ name: "B" });
    unmount();
    await vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS * 2);
    expect(api.previewDecision).toHaveBeenCalledTimes(1);
  });

  it("going from a draft to a hearing starts over", async () => {
    api.previewDecision.mockResolvedValue(incompleteDocument());
    api.getDecision.mockResolvedValue(issuedDocument());
    const { result, rerender } = renderHook(
      ({ source }: { source: DecisionSource }) => useDecision(source),
      { initialProps: { source: draft("") } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.document?.state).toBe("none");
    rerender({ source: hearing(HEARING) });
    expect(result.current.document).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.document?.state).toBe("issued");
  });
});

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLiveDraftAutosave } from "@/hooks/use-live-draft-autosave";
import { LiveDraftError } from "@/lib/live-draft-errors";
import { nextStep } from "@/lib/step";

const mockPutLiveDraft = vi.hoisted(() => vi.fn());
const mockTelemetry = vi.hoisted(() => ({
  saveFailed: vi.fn(),
  autosaveStalled: vi.fn(),
  saveRecovered: vi.fn(),
  restoreFailed: vi.fn(),
}));

vi.mock("@/lib/live-draft-api", () => ({ putLiveDraft: mockPutLiveDraft }));
vi.mock("@/lib/live-draft-telemetry", () => ({
  liveDraftTelemetry: mockTelemetry,
}));

const TRANSCRIPT = {
  background: [{ speaker: "Judge", text: "hello", timestamp: "00:00" }],
  evidence: [],
  facts: [],
};

function payloadGetter(
  payload: unknown = { transcript: TRANSCRIPT, formData: {} }
) {
  return vi.fn().mockReturnValue(payload);
}

beforeEach(() => {
  vi.useFakeTimers();
  mockPutLiveDraft.mockReset().mockResolvedValue(undefined);
  Object.values(mockTelemetry).forEach((fn) => fn.mockReset());
});

afterEach(() => {
  vi.useRealTimers();
});

/** Flush the promise microtask queue while fake timers are installed. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("useLiveDraftAutosave", () => {
  it("writes the payload when asked to save", async () => {
    const getPayload = payloadGetter();
    const { result } = renderHook(() => useLiveDraftAutosave({ getPayload }));

    act(() => result.current.saveNow("interval"));
    await flush();

    expect(mockPutLiveDraft).toHaveBeenCalledWith(TRANSCRIPT, {});
    expect(result.current.state.lastSavedAt).not.toBeNull();
  });

  it("takes a step (lib/step) when a write lands, after any step taken before it", async () => {
    const getPayload = payloadGetter();
    const { result } = renderHook(() => useLiveDraftAutosave({ getPayload }));
    expect(result.current.savedStep()).toBe(0);
    const before = nextStep();

    act(() => result.current.saveNow("interval"));
    await flush();

    expect(result.current.savedStep()).toBeGreaterThan(before);
  });

  it("does not write when there is nothing to save", async () => {
    // The content gating is deliberate existing behaviour and must survive.
    const getPayload = payloadGetter(null);
    const { result } = renderHook(() => useLiveDraftAutosave({ getPayload }));

    act(() => result.current.saveNow("interval"));
    await flush();

    expect(mockPutLiveDraft).not.toHaveBeenCalled();
  });

  it("counts a failure and reports it", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();

    expect(result.current.state.consecutiveFailures).toBe(1);
    expect(result.current.state.failureKind).toBe("network");
    expect(mockTelemetry.saveFailed).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "network", trigger: "interval" })
    );
  });

  it("retries on its own backoff rather than waiting for the next interval", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    await flush();

    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
    expect(mockTelemetry.saveFailed).toHaveBeenLastCalledWith(
      expect.objectContaining({ trigger: "retry" })
    );
  });

  it("backs off further after each failed retry", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();
    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);

    // Second retry is two seconds out, not one.
    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);

    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(3);
  });

  it("clears the warning and reports recovery when a retry succeeds", async () => {
    mockPutLiveDraft
      .mockRejectedValueOnce(new LiveDraftError("network", "boom"))
      .mockRejectedValueOnce(new LiveDraftError("network", "boom"))
      .mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();
    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(result.current.state.consecutiveFailures).toBe(2);

    await act(async () => vi.advanceTimersByTime(2_000));
    await flush();

    expect(result.current.state.consecutiveFailures).toBe(0);
    expect(result.current.state.failureKind).toBeNull();
    expect(result.current.state.lastSavedAt).not.toBeNull();
    expect(mockTelemetry.saveRecovered).toHaveBeenCalledWith(
      expect.objectContaining({ consecutiveFailures: 2 })
    );
  });

  it("escalates once per outage, not on every retry", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();
    // One failure is below the alert threshold â€” nothing escalated yet.
    expect(mockTelemetry.autosaveStalled).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(mockTelemetry.autosaveStalled).toHaveBeenCalledTimes(1);

    await act(async () => vi.advanceTimersByTime(2_000));
    await flush();
    await act(async () => vi.advanceTimersByTime(4_000));
    await flush();
    expect(mockTelemetry.autosaveStalled).toHaveBeenCalledTimes(1);
  });

  it("escalates again after recovering and failing a second time", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();
    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(mockTelemetry.autosaveStalled).toHaveBeenCalledTimes(1);

    mockPutLiveDraft.mockResolvedValue(undefined);
    await act(async () => vi.advanceTimersByTime(2_000));
    await flush();
    expect(result.current.state.consecutiveFailures).toBe(0);

    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    act(() => result.current.saveNow("interval"));
    await flush();
    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(mockTelemetry.autosaveStalled).toHaveBeenCalledTimes(2);
  });

  it("stops retrying once unmounted", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result, unmount } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

    unmount();
    // The cleanup fires a best-effort PUT (consecutiveFailures > 0) then
    // cancels the retry timer. Advancing 30 s must not add further calls.
    await act(async () => vi.advanceTimersByTime(30_000));

    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
  });

  it("does not run two writes at once when a save lands during a retry wait", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    act(() => result.current.saveNow("interval"));
    await flush();

    // An interval save arriving while a retry is pending replaces the retry
    // rather than racing it â€” two concurrent PUTs could land out of order and
    // persist the older transcript.
    act(() => result.current.saveNow("interval"));
    await flush();
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);

    await act(async () => vi.advanceTimersByTime(1_000));
    await flush();
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
  });

  describe("unmount and cancellation (PR #14 review)", () => {
    /** A PUT that stays in flight until the test settles it. */
    function holdPut() {
      let settle: { resolve: () => void; reject: (e: unknown) => void } = {
        resolve: () => undefined,
        reject: () => undefined,
      };
      mockPutLiveDraft.mockImplementationOnce(
        () =>
          new Promise<void>((resolve, reject) => {
            settle = { resolve, reject };
          })
      );
      return () => settle;
    }

    it("writes a save queued behind an in-flight PUT after unmount, once", async () => {
      const settle = holdPut();
      const getPayload = payloadGetter();
      const { result, unmount } = renderHook(() =>
        useLiveDraftAutosave({ getPayload })
      );

      act(() => result.current.saveNow("interval"));
      act(() => result.current.saveNow("pause")); // queued behind the PUT
      unmount();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

      settle().resolve();
      await flush();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);

      await act(async () => vi.advanceTimersByTime(30_000));
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
    });

    it("writes once more after unmount when the in-flight PUT fails, without retrying", async () => {
      const settle = holdPut();
      const { result, unmount } = renderHook(() =>
        useLiveDraftAutosave({ getPayload: payloadGetter() })
      );

      act(() => result.current.saveNow("pause"));
      unmount();
      mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
      settle().reject(new LiveDraftError("network", "boom"));
      await flush();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);

      await act(async () => vi.advanceTimersByTime(30_000));
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
    });

    it("does not write after unmount when the in-flight PUT saved everything", async () => {
      const settle = holdPut();
      const { result, unmount } = renderHook(() =>
        useLiveDraftAutosave({ getPayload: payloadGetter() })
      );

      act(() => result.current.saveNow("pause"));
      unmount();
      settle().resolve();
      await flush();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);
    });

    it("stop waits for the write in flight, then never writes again", async () => {
      const settle = holdPut();
      const { result, unmount } = renderHook(() =>
        useLiveDraftAutosave({ getPayload: payloadGetter() })
      );

      act(() => result.current.saveNow("interval"));
      act(() => result.current.saveNow("pause")); // queued
      let stopped = false;
      let stopping: Promise<void> = Promise.resolve();
      act(() => {
        stopping = result.current.stop().then(() => {
          stopped = true;
        });
      });
      await flush();
      expect(stopped).toBe(false); // still waiting for the PUT

      settle().reject(new LiveDraftError("network", "boom"));
      await act(async () => {
        await stopping;
      });
      expect(stopped).toBe(true);

      act(() => result.current.saveNow("interval"));
      unmount();
      await act(async () => vi.advanceTimersByTime(30_000));
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);
    });

    /** A delete the test completes by hand, recording what ran meanwhile. */
    function heldDelete() {
      let finish: () => void = () => undefined;
      const callsAtStart = { value: -1 };
      const operation = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            callsAtStart.value = mockPutLiveDraft.mock.calls.length;
            finish = resolve;
          })
      );
      return { operation, callsAtStart, finish: () => finish() };
    }

    it("runExclusive waits for the write in flight and holds new saves until the delete is done", async () => {
      const settle = holdPut();
      const { result } = renderHook(() =>
        useLiveDraftAutosave({ getPayload: payloadGetter() })
      );
      const del = heldDelete();

      act(() => result.current.saveNow("interval"));
      let deleting: Promise<void> = Promise.resolve();
      act(() => {
        deleting = result.current.runExclusive(del.operation);
      });
      // A save arriving while the delete waits must not start a second PUT.
      act(() => result.current.saveNow("pause"));
      await flush();
      expect(del.operation).not.toHaveBeenCalled();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

      settle().resolve();
      await flush();
      expect(del.operation).toHaveBeenCalledTimes(1);
      expect(del.callsAtStart.value).toBe(1);

      // Still nothing written while the delete runs.
      act(() => result.current.saveNow("interval"));
      await flush();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

      del.finish();
      await act(async () => {
        await deleting;
      });
      await flush();
      // The saves that arrived meanwhile are written once, after the delete.
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
    });

    it("runExclusive holds a retry that falls due during the delete", async () => {
      mockPutLiveDraft.mockRejectedValueOnce(
        new LiveDraftError("network", "boom")
      );
      const { result } = renderHook(() =>
        useLiveDraftAutosave({ getPayload: payloadGetter() })
      );
      const del = heldDelete();

      act(() => result.current.saveNow("interval"));
      await flush();
      let deleting: Promise<void> = Promise.resolve();
      act(() => {
        deleting = result.current.runExclusive(del.operation);
      });
      await flush();
      await act(async () => vi.advanceTimersByTime(30_000)); // retry due
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

      del.finish();
      await act(async () => {
        await deleting;
      });
      await flush();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
    });

    it("runExclusive holds the unmount flush until the delete is done", async () => {
      mockPutLiveDraft.mockRejectedValueOnce(
        new LiveDraftError("network", "boom")
      );
      const { result, unmount } = renderHook(() =>
        useLiveDraftAutosave({ getPayload: payloadGetter() })
      );
      const del = heldDelete();

      act(() => result.current.saveNow("interval"));
      await flush();
      let deleting: Promise<void> = Promise.resolve();
      act(() => {
        deleting = result.current.runExclusive(del.operation);
      });
      await flush();
      unmount(); // failing saves: the unmount flush is due
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

      del.finish();
      await deleting;
      await flush();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
    });

    it("runExclusive releases held saves even when the delete fails", async () => {
      const { result } = renderHook(() =>
        useLiveDraftAutosave({ getPayload: payloadGetter() })
      );
      let fail: (e: unknown) => void = () => undefined;
      let deleting: Promise<unknown> = Promise.resolve();
      act(() => {
        deleting = result.current
          .runExclusive(
            () =>
              new Promise<void>((_resolve, reject) => {
                fail = reject;
              })
          )
          .catch((e) => e);
      });
      await flush();
      act(() => result.current.saveNow("interval"));
      expect(mockPutLiveDraft).not.toHaveBeenCalled();

      fail(new Error("delete failed"));
      await act(async () => {
        await deleting;
      });
      await flush();
      expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);
    });
  });
});

describe("flushing before leaving on purpose (DIAAT-332)", () => {
  it("writes the current payload and resolves once it is stored", async () => {
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    expect(await act(() => result.current.flush())).toBe(true);

    expect(mockPutLiveDraft).toHaveBeenCalledWith(TRANSCRIPT, {});
    expect(result.current.state.lastSavedAt).not.toBeNull();
  });

  it("resolves false, having written nothing, when there is no payload to write", async () => {
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: () => null })
    );

    expect(await act(() => result.current.flush())).toBe(false);

    expect(mockPutLiveDraft).not.toHaveBeenCalled();
  });

  it("rejects when the payload could not be stored", async () => {
    mockPutLiveDraft.mockRejectedValueOnce(
      new LiveDraftError("network", "boom")
    );
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    await expect(result.current.flush()).rejects.toThrow("boom");
  });

  it("writes nothing once saving has stopped (the draft was submitted)", async () => {
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );
    await act(() => result.current.stop());

    expect(await act(() => result.current.flush())).toBe(false);

    expect(mockPutLiveDraft).not.toHaveBeenCalled();
  });

  it("waits for a write in flight, so nothing writes alongside it", async () => {
    let finishFirst: () => void = () => undefined;
    mockPutLiveDraft.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishFirst = resolve;
        })
    );
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );
    act(() => result.current.saveNow("interval"));

    let flushed = false;
    const flushing = result.current.flush().then(() => {
      flushed = true;
    });
    await flush();
    expect(flushed).toBe(false);
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);

    finishFirst();
    await act(() => flushing);
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2);
  });
});

describe("a flush queued behind a delete (DIAAT-332)", () => {
  it("writes only once the delete has finished, so the delete cannot erase it", async () => {
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );
    let finishDelete: () => void = () => undefined;
    const deleteDraft = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishDelete = resolve;
        })
    );
    let deleting: Promise<void> = Promise.resolve();
    act(() => {
      deleting = result.current.runExclusive(deleteDraft);
    });
    await flush();
    expect(deleteDraft).toHaveBeenCalledTimes(1);

    let flushed = false;
    const flushing = result.current.flush().then(() => {
      flushed = true;
    });
    await flush();
    // Not while the delete is pending: it would land after this write.
    expect(mockPutLiveDraft).not.toHaveBeenCalled();
    expect(flushed).toBe(false);

    finishDelete();
    await act(() => Promise.all([deleting, flushing]));
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);
    expect(flushed).toBe(true);
  });

  it("still runs after a delete that failed", async () => {
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );
    const deleting = result.current.runExclusive(() =>
      Promise.reject(new Error("delete failed"))
    );
    await act(async () => {
      await expect(deleting).rejects.toThrow("delete failed");
      await result.current.flush();
    });
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(1);
  });
});

describe("a flush's write (DIAAT-332)", () => {
  it("is waited for by stop(), so a submission's delete cannot land before it", async () => {
    let finish: () => void = () => undefined;
    mockPutLiveDraft.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );
    const flushing = result.current.flush();
    await flush();

    let stopped = false;
    const stopping = result.current.stop().then(() => {
      stopped = true;
    });
    await flush();
    expect(stopped).toBe(false);

    finish();
    await act(() => Promise.all([flushing, stopping]));
    expect(stopped).toBe(true);
  });

  it("hands a failure back to autosave, which records it and retries", async () => {
    mockPutLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    const { result } = renderHook(() =>
      useLiveDraftAutosave({ getPayload: payloadGetter() })
    );

    await act(async () => {
      await expect(result.current.flush()).rejects.toThrow("boom");
    });
    await flush();

    expect(result.current.state.consecutiveFailures).toBeGreaterThan(0);
    expect(mockPutLiveDraft).toHaveBeenCalledTimes(2); // the flush, then autosave's own
  });
});

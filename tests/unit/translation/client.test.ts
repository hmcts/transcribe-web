import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranslationSessionError } from "@/lib/translation/api";
import { MicrophoneError } from "@/lib/translation/audio";
import {
  END_GRACE_MS,
  MAX_BUFFERED_BYTES,
  RECONNECT_DELAYS_MS,
  TranslationClient,
} from "@/lib/translation/client";
import {
  initialTranslationState,
  type TranslationAction,
  type TranslationSessionState,
  translationReducer,
} from "@/lib/translation/state";
import { ALBANIAN, fakeDeps } from "./fakes";

function setup(overrides: Parameters<typeof fakeDeps>[0] = {}) {
  const fake = fakeDeps(overrides);
  let state: TranslationSessionState = initialTranslationState;
  const actions: TranslationAction[] = [];
  const client = new TranslationClient((action) => {
    actions.push(action);
    state = translationReducer(state, action);
  }, fake.deps);
  return { ...fake, client, actions, state: () => state };
}

async function live(t: ReturnType<typeof setup>) {
  await t.client.start(ALBANIAN);
  t.last().open();
  t.last().receive({ type: "ready", language: "sq", speechInput: true });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("TranslationClient", () => {
  it("opens the microphone, gets a ticket and connects with both subprotocols", async () => {
    const t = setup();
    await t.client.start(ALBANIAN);
    expect(
      vi.mocked(t.deps.startAudio).mock.invocationCallOrder[0]
    ).toBeLessThan(vi.mocked(t.deps.createSession).mock.invocationCallOrder[0]);
    expect(t.deps.createSession).toHaveBeenCalledWith("sq");
    expect(t.last().url).toBe("ws://test/translation/ws");
    expect(t.last().protocols).toEqual([
      "benchnotes.translation.v1",
      "ticket-1",
    ]);
    expect(t.last().binaryType).toBe("arraybuffer");
    expect(t.state().phase).toBe("starting");
  });

  it("streams audio frames as binary once open, and shows partials and finals", async () => {
    const t = setup();
    await live(t);
    t.frame();
    t.frame();
    expect(t.last().sent.filter((d) => d instanceof ArrayBuffer)).toHaveLength(
      2
    );

    t.last().receive({
      type: "partial",
      id: "u1",
      detectedLanguage: "en",
      source: "Hel",
      translation: "",
    });
    t.last().receive({
      type: "final",
      id: "u1",
      detectedLanguage: "en",
      source: "Hello.",
      translation: "Përshëndetje.",
    });
    expect(t.state().statements).toEqual([
      expect.objectContaining({ id: "s1:u1", source: "Hello.", final: true }),
    ]);
  });

  it("does not send audio before the socket is open", async () => {
    const t = setup();
    await t.client.start(ALBANIAN);
    t.frame();
    expect(t.last().sent).toEqual([]);
  });

  it("pauses (and stops sending audio), then resumes", async () => {
    const t = setup();
    await live(t);
    t.client.pause();
    t.frame();
    expect(t.last().controls()).toEqual(["pause"]);
    expect(t.last().sent.some((d) => d instanceof ArrayBuffer)).toBe(false);
    expect(t.state().phase).toBe("paused");

    t.client.resume();
    t.frame();
    expect(t.last().controls()).toEqual(["pause", "resume"]);
    expect(t.last().sent.some((d) => d instanceof ArrayBuffer)).toBe(true);
    expect(t.state().phase).toBe("live");
  });

  it("tells the worklet to drop its partial frame at each pause and resume", async () => {
    const t = setup();
    await live(t);
    t.client.pause();
    t.client.resume();
    expect(t.setAudioPaused.mock.calls).toEqual([[true], [false]]);
  });

  it("stops sending audio when the service reports paused, and resumes on Resume", async () => {
    const t = setup();
    await live(t);
    t.last().receive({ type: "status", state: "paused" });
    t.frame();
    expect(t.last().sent.some((d) => d instanceof ArrayBuffer)).toBe(false);
    expect(t.state().phase).toBe("paused");
    expect(t.setAudioPaused).toHaveBeenCalledWith(true);

    t.client.resume();
    t.frame();
    expect(t.last().controls()).toEqual(["resume"]);
    expect(t.last().sent.some((d) => d instanceof ArrayBuffer)).toBe(true);
    expect(t.state().phase).toBe("live");
  });

  it("follows the service back to listening after a pause it reported", async () => {
    const t = setup();
    await live(t);
    t.last().receive({ type: "status", state: "paused" });
    t.last().receive({ type: "status", state: "listening" });
    t.frame();
    expect(t.last().sent.some((d) => d instanceof ArrayBuffer)).toBe(true);
    expect(t.state().phase).toBe("live");
  });

  it("clears an earlier warning when the service pauses and then listens again", async () => {
    const t = setup();
    await live(t);
    t.last().receive({ type: "status", state: "no_audio" });
    t.last().receive({ type: "status", state: "paused" });
    t.last().receive({ type: "status", state: "listening" });
    expect(t.state()).toMatchObject({ phase: "live", status: "listening" });
  });

  it("stays paused if the service says listening while the user has paused", async () => {
    const t = setup();
    await live(t);
    t.client.pause();
    t.last().receive({ type: "status", state: "listening" });
    t.frame();
    expect(t.last().sent.some((d) => d instanceof ArrayBuffer)).toBe(false);
    expect(t.state().phase).toBe("paused");
  });

  it("drops audio frames while the socket's send buffer is backed up", async () => {
    const t = setup();
    await live(t);
    t.last().bufferedAmount = MAX_BUFFERED_BYTES + 1;
    t.frame();
    expect(t.last().sent.some((d) => d instanceof ArrayBuffer)).toBe(false);
    t.last().bufferedAmount = 0;
    t.frame();
    expect(t.last().sent.filter((d) => d instanceof ArrayBuffer)).toHaveLength(
      1
    );
  });

  it("ends: sends end, stops the microphone, and closes after the server's ended", async () => {
    const t = setup();
    await live(t);
    const socket = t.last();
    t.client.end();
    expect(socket.controls()).toEqual(["end"]);
    expect(t.stopAudio).toHaveBeenCalled();
    expect(t.state().phase).toBe("ended");
    expect(socket.closedWith).toBeUndefined();
    socket.receive({ type: "ended" });
    expect(socket.closedWith).toBe(1000);
  });

  it("closes the socket itself if the server never says ended", async () => {
    const t = setup();
    await live(t);
    const socket = t.last();
    t.client.end();
    vi.advanceTimersByTime(END_GRACE_MS);
    expect(socket.closedWith).toBe(1000);
  });

  it("ends when the server ends the session", async () => {
    const t = setup();
    await live(t);
    t.last().receive({ type: "ended" });
    expect(t.state().phase).toBe("ended");
    expect(t.stopAudio).toHaveBeenCalled();
    expect(t.last().closedWith).toBe(1000);
  });

  it("reconnects with backoff and a new ticket after an unexpected close, keeping the statements", async () => {
    const t = setup();
    await live(t);
    t.last().receive({
      type: "final",
      id: "u1",
      detectedLanguage: "en",
      source: "One.",
      translation: "Një.",
    });
    t.last().drop(1006);
    expect(t.state().phase).toBe("reconnecting");
    expect(t.deps.createSession).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[0]);
    expect(t.deps.createSession).toHaveBeenCalledTimes(2);
    expect(t.last().protocols[1]).toBe("ticket-2");
    t.last().open();
    t.last().receive({ type: "ready", language: "sq", speechInput: true });
    expect(t.state().phase).toBe("live");
    expect(t.state().statements).toHaveLength(1);
    expect(t.stopAudio).not.toHaveBeenCalled();
  });

  it("keeps the statements of each session apart when the new session's ids start again", async () => {
    const t = setup();
    await live(t);
    t.last().receive({
      type: "final",
      id: "u1",
      detectedLanguage: "en",
      source: "Before.",
      translation: "Para.",
    });
    t.last().drop(1006);
    await vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[0]);
    t.last().open();
    t.last().receive({ type: "ready", language: "sq", speechInput: true });
    t.last().receive({
      type: "partial",
      id: "u1",
      detectedLanguage: "en",
      source: "Aft",
      translation: "",
    });
    expect(t.state().statements.map((s) => [s.id, s.source])).toEqual([
      ["s1:u1", "Before."],
      ["s2:u1", "Aft"],
    ]);
  });

  it("asks the new connection to pause if the user had paused", async () => {
    const t = setup();
    await live(t);
    t.client.pause();
    t.last().drop(1011);
    await vi.advanceTimersByTimeAsync(RECONNECT_DELAYS_MS[0]);
    t.last().open();
    t.last().receive({ type: "ready", language: "sq", speechInput: true });
    expect(t.last().controls()).toEqual(["pause"]);
    expect(t.state().phase).toBe("paused");
  });

  it("gives up after the last backoff step", async () => {
    const t = setup();
    await live(t);
    for (const delay of RECONNECT_DELAYS_MS) {
      t.last().drop(1006);
      await vi.advanceTimersByTimeAsync(delay);
    }
    t.last().drop(1006);
    expect(t.state()).toMatchObject({
      phase: "failed",
      failure: "unavailable",
    });
    expect(t.stopAudio).toHaveBeenCalled();
  });

  it("does not reconnect on 4401, and fails as unavailable", async () => {
    const t = setup();
    await live(t);
    t.last().drop(4401);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.deps.createSession).toHaveBeenCalledTimes(1);
    expect(t.state()).toMatchObject({
      phase: "failed",
      failure: "unavailable",
    });
  });

  it("does not reconnect on 4403, and reports the flag as switched off", async () => {
    const t = setup();
    await live(t);
    t.last().drop(4403);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.deps.createSession).toHaveBeenCalledTimes(1);
    expect(t.state()).toMatchObject({
      phase: "failed",
      failure: "switched_off",
    });
    expect(t.deps.onSwitchedOff).toHaveBeenCalled();
  });

  it("fails at once when the first connection closes before ready (no service)", async () => {
    const t = setup();
    await t.client.start(ALBANIAN);
    t.last().drop(1006);
    expect(t.state()).toMatchObject({
      phase: "failed",
      failure: "unavailable",
    });
    expect(t.stopAudio).toHaveBeenCalled();
  });

  it("reports the flag switched off when the API refuses the ticket", async () => {
    const t = setup({
      createSession: vi.fn(async () => {
        throw new TranslationSessionError("switched_off", "off");
      }),
    });
    await t.client.start(ALBANIAN);
    expect(t.state()).toMatchObject({
      phase: "failed",
      failure: "switched_off",
    });
    expect(t.deps.onSwitchedOff).toHaveBeenCalled();
    expect(t.stopAudio).toHaveBeenCalled();
  });

  it.each([
    ["microphone_blocked", new MicrophoneError("microphone_blocked", "x")],
    ["no_microphone", new MicrophoneError("no_microphone", "x")],
    ["unavailable", new Error("worklet failed to load")],
  ])("fails as %s when the microphone cannot start", async (failure, error) => {
    const t = setup({
      startAudio: vi.fn(async () => {
        throw error;
      }),
    });
    await t.client.start(ALBANIAN);
    expect(t.state()).toMatchObject({ phase: "failed", failure });
    expect(t.deps.createSession).not.toHaveBeenCalled();
  });

  it("releases everything on dispose and ignores late events", async () => {
    const t = setup();
    await live(t);
    const socket = t.last();
    t.client.dispose();
    expect(t.stopAudio).toHaveBeenCalled();
    expect(socket.closedWith).toBe(1000);
    const before = t.actions.length;
    socket.onmessage?.({ data: JSON.stringify({ type: "ended" }) });
    expect(t.actions).toHaveLength(before);
  });

  it.each([
    ["dispose", (client: TranslationClient) => client.dispose()],
    ["End", (client: TranslationClient) => client.end()],
  ])("aborts a microphone still starting on %s", async (_name, stop) => {
    let signal: AbortSignal | undefined;
    const t = setup({
      startAudio: vi.fn((_onFrame, s?: AbortSignal) => {
        signal = s;
        return new Promise<never>((_resolve, reject) =>
          s?.addEventListener("abort", () => reject(s.reason))
        );
      }),
    });
    const starting = t.client.start(ALBANIAN);
    stop(t.client);
    await starting;
    expect(signal?.aborted).toBe(true);
    expect(t.state().phase).not.toBe("failed");
    expect(t.deps.createSession).not.toHaveBeenCalled();
  });

  it("stops a microphone that opens after dispose", async () => {
    let resolve: (value: { stop: () => void }) => void = () => undefined;
    const stop = vi.fn();
    const t = setup({
      startAudio: vi.fn(
        () =>
          new Promise<{ stop: () => void }>((r) => {
            resolve = r;
          })
      ),
    });
    const starting = t.client.start(ALBANIAN);
    t.client.dispose();
    resolve({ stop });
    await starting;
    expect(stop).toHaveBeenCalled();
    expect(t.deps.createSession).not.toHaveBeenCalled();
  });
});

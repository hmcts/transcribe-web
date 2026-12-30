import { afterEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiClient: { request } }));

import {
  createTranslationSession,
  fetchTranslationLanguages,
} from "@/lib/translation/api";
import {
  MicrophoneError,
  PCM_PROCESSOR,
  PCM_WORKLET_URL,
  startAudioCapture,
} from "@/lib/translation/audio";
import { ALBANIAN } from "./fakes";

afterEach(() => {
  request.mockReset();
  vi.unstubAllGlobals();
});

describe("createTranslationSession", () => {
  it("posts the language and returns the ticket", async () => {
    request.mockResolvedValue({
      data: {
        sessionId: "s1",
        ticket: "t",
        websocketPath: "/translation/ws",
        language: ALBANIAN,
      },
    });
    await expect(createTranslationSession("sq")).resolves.toEqual({
      sessionId: "s1",
      ticket: "t",
      websocketPath: "/translation/ws",
      language: ALBANIAN,
    });
    expect(request).toHaveBeenCalledWith("/translation/sessions", {
      method: "POST",
      body: JSON.stringify({ language: "sq" }),
    });
  });

  it("says switched off for 403 translation_disabled, unavailable otherwise", async () => {
    request.mockResolvedValue({
      error: "off",
      status: 403,
      code: "translation_disabled",
    });
    await expect(createTranslationSession("sq")).rejects.toMatchObject({
      kind: "switched_off",
    });
    request.mockResolvedValue({ error: "boom", status: 500 });
    await expect(createTranslationSession("sq")).rejects.toMatchObject({
      kind: "unavailable",
    });
    request.mockResolvedValue({ data: { ticket: "t" } });
    await expect(createTranslationSession("sq")).rejects.toMatchObject({
      kind: "unavailable",
    });
  });
});

describe("fetchTranslationLanguages", () => {
  it("returns the languages, or why not", async () => {
    request.mockResolvedValue({ data: { languages: [ALBANIAN] } });
    await expect(fetchTranslationLanguages()).resolves.toEqual({
      ok: true,
      languages: [ALBANIAN],
    });
    request.mockResolvedValue({ error: "off", code: "translation_disabled" });
    await expect(fetchTranslationLanguages()).resolves.toEqual({
      ok: false,
      switchedOff: true,
    });
    request.mockResolvedValue({ data: "nonsense" });
    await expect(fetchTranslationLanguages()).resolves.toEqual({
      ok: false,
      switchedOff: false,
    });
  });
});

function stubAudio({ getUserMedia }: { getUserMedia: () => Promise<unknown> }) {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] };
  const port: {
    onmessage: ((e: MessageEvent) => void) | null;
    postMessage: ReturnType<typeof vi.fn>;
  } = {
    onmessage: null,
    postMessage: vi.fn(),
  };
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  const context = {
    state: "suspended",
    audioWorklet: { addModule: vi.fn(async () => undefined) },
    createMediaStreamSource: vi.fn(() => source),
    resume: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };
  const nodeOptions: unknown[] = [];
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn(async () => {
        await getUserMedia();
        return stream;
      }),
    },
  });
  vi.stubGlobal(
    "AudioContext",
    vi.fn(function AudioContext() {
      return context;
    })
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    vi.fn(function AudioWorkletNode(
      _ctx: unknown,
      name: string,
      options: unknown
    ) {
      nodeOptions.push([name, options]);
      return { port };
    })
  );
  return { track, port, source, context, nodeOptions };
}

describe("startAudioCapture", () => {
  it("asks for echo-cancelled, noise-suppressed audio and streams worklet frames", async () => {
    const audio = stubAudio({ getUserMedia: async () => undefined });
    const frames: ArrayBuffer[] = [];
    const capture = await startAudioCapture((f) => frames.push(f));

    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      audio: expect.objectContaining({
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      }),
    });
    expect(audio.context.audioWorklet.addModule).toHaveBeenCalledWith(
      PCM_WORKLET_URL
    );
    expect(audio.nodeOptions[0]).toEqual([
      PCM_PROCESSOR,
      expect.objectContaining({ numberOfOutputs: 0 }),
    ]);
    expect(audio.source.connect).toHaveBeenCalled();
    expect(audio.context.resume).toHaveBeenCalled();

    const frame = new ArrayBuffer(3200);
    audio.port.onmessage?.({ data: frame } as MessageEvent);
    expect(frames).toEqual([frame]);

    capture.stop();
    expect(audio.port.postMessage).toHaveBeenCalledWith("stop");
    expect(audio.track.stop).toHaveBeenCalled();
    expect(audio.context.close).toHaveBeenCalled();
  });

  it.each([
    ["NotAllowedError", "microphone_blocked"],
    ["NotFoundError", "no_microphone"],
  ])("turns %s into %s", async (name, kind) => {
    stubAudio({
      getUserMedia: async () => {
        throw Object.assign(new Error(name), { name });
      },
    });
    const error = await startAudioCapture(() => undefined).catch((e) => e);
    expect(error).toBeInstanceOf(MicrophoneError);
    expect(error.kind).toBe(kind);
  });

  it("releases the microphone at once when aborted while the worklet is loading", async () => {
    const audio = stubAudio({ getUserMedia: async () => undefined });
    audio.context.audioWorklet.addModule.mockReturnValue(
      new Promise(() => undefined)
    );
    const controller = new AbortController();
    const started = startAudioCapture(() => undefined, controller.signal);
    await vi.waitFor(() =>
      expect(audio.context.audioWorklet.addModule).toHaveBeenCalled()
    );
    controller.abort();
    await expect(started).rejects.toBeDefined();
    expect(audio.track.stop).toHaveBeenCalled();
    expect(audio.context.close).toHaveBeenCalled();
  });

  it("stops the microphone when the worklet cannot load", async () => {
    const audio = stubAudio({ getUserMedia: async () => undefined });
    audio.context.audioWorklet.addModule.mockRejectedValue(
      new Error("blocked")
    );
    await expect(startAudioCapture(() => undefined)).rejects.toThrow("blocked");
    expect(audio.track.stop).toHaveBeenCalled();
    expect(audio.context.close).toHaveBeenCalled();
  });
});

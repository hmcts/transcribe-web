import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BLOCKED,
  canDictate,
  NO_MICROPHONE,
  NOT_WORKING,
  NOTHING_HEARD,
  NOTHING_HEARD_MS,
  useAskDictation,
} from "@/lib/ask/use-ask-dictation";

// DIAAT-536: asking by voice, through the speech service dictation uses.

type Handler = (sender: unknown, event: unknown) => void;

interface FakeTranscriber {
  transcribing?: Handler;
  transcribed?: Handler;
  canceled?: Handler;
  sessionStopped?: Handler;
  startTranscribingAsync: ReturnType<typeof vi.fn>;
  stopTranscribingAsync: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

const speech = vi.hoisted(() => ({
  transcribers: [] as FakeTranscriber[],
  configs: [] as Record<string, unknown>[],
  startFails: false,
}));

vi.mock("microsoft-cognitiveservices-speech-sdk", () => {
  class ConversationTranscriber {
    startTranscribingAsync = vi.fn(
      (ok: () => void, failed: (e: string) => void) =>
        speech.startFails ? failed("refused") : ok()
    );
    stopTranscribingAsync = vi.fn((ok: () => void) => ok());
    close = vi.fn();
    constructor() {
      speech.transcribers.push(this as unknown as FakeTranscriber);
    }
  }
  return {
    SpeechConfig: {
      fromEndpoint: vi.fn((endpoint: URL) => {
        const config: Record<string, unknown> = {
          endpoint: endpoint.toString(),
          properties: {},
        };
        config.enableDictation = vi.fn(() => {
          config.dictation = true;
        });
        config.setProfanity = vi.fn((option: number) => {
          config.profanity = option;
        });
        config.setProperty = vi.fn((name: string, value: string) => {
          (config.properties as Record<string, string>)[name] = value;
        });
        speech.configs.push(config);
        return config;
      }),
    },
    AudioConfig: { fromStreamInput: vi.fn(() => ({})) },
    ConversationTranscriber,
    ProfanityOption: { Raw: 2 },
    ResultReason: { NoMatch: 0, RecognizedSpeech: 3 },
    CancellationReason: { EndOfStream: 0, Error: 1 },
  };
});

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiClient: { request } }));

const latest = () => speech.transcribers[speech.transcribers.length - 1];

function microphone() {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  return { track, stream };
}

let getUserMedia: ReturnType<typeof vi.fn>;

function givesToken() {
  request.mockResolvedValue({
    data: { token: "speech-token", endpoint: "https://benchnotes.example" },
    status: 200,
  });
}

function dictation() {
  const onHeard = vi.fn();
  const onDone = vi.fn();
  const onProblem = vi.fn();
  const view = renderHook(() =>
    useAskDictation({ onHeard, onDone, onProblem })
  );
  return { ...view, onHeard, onDone, onProblem };
}

async function listening(view: ReturnType<typeof dictation>) {
  await act(async () => {
    await view.result.current.start();
  });
}

beforeEach(() => {
  speech.transcribers.length = 0;
  speech.configs.length = 0;
  speech.startFails = false;
  request.mockReset();
  getUserMedia = vi.fn();
  Object.defineProperty(navigator, "mediaDevices", {
    value: { getUserMedia },
    configurable: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("asking by voice", () => {
  it("listens as dictation does: a token from Ask's route, the microphone, then the token's endpoint in British English", async () => {
    givesToken();
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();

    await listening(view);

    expect(request).toHaveBeenCalledWith("/v1/ask/speech-token", {
      method: "GET",
    });
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    expect(speech.configs).toEqual([
      expect.objectContaining({
        endpoint: "https://benchnotes.example/",
        authorizationToken: "speech-token",
        speechRecognitionLanguage: "en-GB",
        dictation: true,
        profanity: 2,
        properties: { Speech_SegmentationSilenceTimeoutMs: "1800" },
      }),
    ]);
    expect(view.result.current.listening).toBe("on");
  });

  it("gives what's heard as it's heard, then all of it when the judge stops speaking, and lets the microphone go", async () => {
    givesToken();
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();
    await listening(view);

    act(() =>
      latest().transcribing?.(null, { result: { text: "what did the" } })
    );
    expect(view.onHeard).toHaveBeenLastCalledWith("what did the");

    act(() =>
      latest().transcribed?.(null, {
        result: { reason: 3, text: " What did the appellant say? " },
      })
    );

    expect(view.onHeard).toHaveBeenLastCalledWith(
      "What did the appellant say?"
    );
    expect(view.onDone).toHaveBeenCalledExactlyOnceWith(
      "What did the appellant say?"
    );
    expect(latest().stopTranscribingAsync).toHaveBeenCalledOnce();
    expect(latest().close).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.result.current.listening).toBe("off");
    expect(view.onProblem).not.toHaveBeenCalled();
  });

  it("waits for words: a result without any doesn't end it", async () => {
    givesToken();
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);

    act(() =>
      latest().transcribed?.(null, { result: { reason: 0, text: "" } })
    );
    act(() =>
      latest().transcribed?.(null, { result: { reason: 3, text: "  " } })
    );

    expect(view.onDone).not.toHaveBeenCalled();
    expect(view.result.current.listening).toBe("on");
  });

  it("stops when the judge says so, keeping what was heard and giving nothing more", async () => {
    givesToken();
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();
    await listening(view);
    act(() => latest().transcribing?.(null, { result: { text: "what did" } }));
    const transcriber = latest();

    act(() => view.result.current.stop());
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "What did?" },
      })
    );

    expect(view.onHeard).toHaveBeenCalledOnce();
    expect(view.onDone).not.toHaveBeenCalled();
    expect(view.onProblem).not.toHaveBeenCalled();
    expect(transcriber.stopTranscribingAsync).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.result.current.listening).toBe("off");
  });

  it.each([
    ["NotAllowedError", BLOCKED],
    ["SecurityError", BLOCKED],
    ["NotFoundError", NO_MICROPHONE],
    ["OverconstrainedError", NO_MICROPHONE],
    ["NotReadableError", NOT_WORKING],
  ])("says so when the browser gives no microphone (%s)", async (name, message) => {
    givesToken();
    getUserMedia.mockRejectedValue(new DOMException("refused", name));
    const view = dictation();

    await listening(view);

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(message);
    expect(speech.transcribers).toEqual([]);
    expect(view.result.current.listening).toBe("off");
  });

  it("says dictation isn't working when there's no token, without asking for the microphone", async () => {
    request.mockResolvedValue({
      error: "Ask about this hearing is switched off.",
      status: 403,
    });
    const view = dictation();

    await listening(view);

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(NOT_WORKING);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(view.result.current.listening).toBe("off");
  });

  it("says dictation isn't working when the service can't start, and lets the microphone go", async () => {
    givesToken();
    speech.startFails = true;
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();

    await listening(view);

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(NOT_WORKING);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.result.current.listening).toBe("off");
  });

  it("says dictation isn't working when the service fails part way, and lets the microphone go", async () => {
    givesToken();
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();
    await listening(view);
    act(() => latest().transcribing?.(null, { result: { text: "what did" } }));

    act(() => latest().canceled?.(null, { reason: 1 }));

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(NOT_WORKING);
    expect(view.onDone).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("ends with what was heard when the service ends without an error", async () => {
    givesToken();
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);
    act(() => latest().transcribing?.(null, { result: { text: "what did" } }));

    act(() => latest().sessionStopped?.(null, {}));

    expect(view.onDone).toHaveBeenCalledExactlyOnceWith("what did");
  });

  it("says nothing was heard when the service ends before a word", async () => {
    givesToken();
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);

    act(() => latest().canceled?.(null, { reason: 0 }));

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(NOTHING_HEARD);
    expect(view.onDone).not.toHaveBeenCalled();
  });

  it("stops when nothing is heard for ten seconds", async () => {
    vi.useFakeTimers();
    givesToken();
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();
    await listening(view);

    act(() => vi.advanceTimersByTime(NOTHING_HEARD_MS - 1));
    expect(view.onProblem).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(NOTHING_HEARD);
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.result.current.listening).toBe("off");
  });

  it("counts the ten seconds from the last word heard, then ends with it", async () => {
    vi.useFakeTimers();
    givesToken();
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);

    act(() => vi.advanceTimersByTime(NOTHING_HEARD_MS - 1));
    act(() => latest().transcribing?.(null, { result: { text: "what did" } }));
    act(() => vi.advanceTimersByTime(NOTHING_HEARD_MS - 1));
    expect(view.onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));

    expect(view.onDone).toHaveBeenCalledExactlyOnceWith("what did");
  });

  it("lets the microphone go, saying nothing, when the box goes mid-listening", async () => {
    givesToken();
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();
    await listening(view);
    const transcriber = latest();

    view.unmount();

    expect(transcriber.stopTranscribingAsync).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.onDone).not.toHaveBeenCalled();
    expect(view.onProblem).not.toHaveBeenCalled();
  });

  it("stopped before the microphone comes, lets it go as soon as it does", async () => {
    givesToken();
    const { track, stream } = microphone();
    let give: ((stream: MediaStream) => void) | undefined;
    getUserMedia.mockReturnValue(
      new Promise<MediaStream>((resolve) => {
        give = resolve;
      })
    );
    const view = dictation();

    let started: Promise<void> = Promise.resolve();
    act(() => {
      started = view.result.current.start();
    });
    await act(async () => {
      await Promise.resolve();
    });
    act(() => view.result.current.stop());
    await act(async () => {
      give?.(stream);
      await started;
    });

    expect(track.stop).toHaveBeenCalledOnce();
    expect(speech.transcribers).toEqual([]);
    expect(view.result.current.listening).toBe("off");
    expect(view.onProblem).not.toHaveBeenCalled();
  });

  it("listens once at a time", async () => {
    givesToken();
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);

    await listening(view);

    expect(request).toHaveBeenCalledOnce();
    expect(speech.transcribers).toHaveLength(1);
  });
});

describe("whether the browser can dictate", () => {
  it("can when it can be asked for the microphone", () => {
    expect(canDictate()).toBe(true);
  });

  it("can't without one", () => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: undefined,
      configurable: true,
    });
    expect(canDictate()).toBe(false);
  });
});

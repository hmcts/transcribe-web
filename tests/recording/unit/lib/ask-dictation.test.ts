import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_OUT } from "@/lib/ask/answer";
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
  /** The service saying it has started, or stopped, when that's held back. */
  started?: () => void;
  stopped?: () => void;
}

const speech = vi.hoisted(() => ({
  transcribers: [] as FakeTranscriber[],
  configs: [] as Record<string, unknown>[],
  startFails: false,
  startsLater: false,
  stopsLater: false,
}));

vi.mock("microsoft-cognitiveservices-speech-sdk", () => {
  class ConversationTranscriber {
    started?: () => void;
    stopped?: () => void;
    startTranscribingAsync = vi.fn(
      (ok: () => void, failed: (e: string) => void) => {
        if (speech.startFails) failed("refused");
        else if (speech.startsLater) this.started = ok;
        else ok();
      }
    );
    stopTranscribingAsync = vi.fn((ok: () => void) => {
      if (speech.stopsLater) this.stopped = ok;
      else ok();
    });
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

const recordingFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/recording/browser-fetch", () => ({ recordingFetch }));

const latest = () => speech.transcribers[speech.transcribers.length - 1];

function microphone() {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  return { track, stream };
}

let getUserMedia: ReturnType<typeof vi.fn>;

function tokenResponse(
  body: unknown = {
    token: "speech-token",
    endpoint: "https://benchnotes.example",
  },
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function givesToken() {
  recordingFetch.mockImplementation(async () => tokenResponse());
}

function dictation() {
  const onHeard = vi.fn();
  const onDone = vi.fn();
  const onFinalAfterStop = vi.fn();
  const onProblem = vi.fn();
  const view = renderHook(() =>
    useAskDictation({ onHeard, onDone, onFinalAfterStop, onProblem })
  );
  return { ...view, onHeard, onDone, onFinalAfterStop, onProblem };
}

async function listening(view: ReturnType<typeof dictation>) {
  await act(async () => {
    await view.result.current.start();
  });
}

/** Starts listening with the token held back, for what happens before it comes. */
function startingWithTokenToCome(view: ReturnType<typeof dictation>) {
  let give: ((response: Response) => void) | undefined;
  recordingFetch.mockReturnValue(
    new Promise<Response>((resolve) => {
      give = resolve;
    })
  );
  let started: Promise<void> = Promise.resolve();
  act(() => {
    started = view.result.current.start();
  });
  return async () => {
    await act(async () => {
      give?.(tokenResponse());
      await started;
    });
  };
}

beforeEach(() => {
  speech.transcribers.length = 0;
  speech.configs.length = 0;
  speech.startFails = false;
  speech.startsLater = false;
  speech.stopsLater = false;
  recordingFetch.mockReset();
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

    expect(recordingFetch).toHaveBeenCalledWith("/api/v1/ask/speech-token", {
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

  it("is starting, not listening, until the service has started", async () => {
    givesToken();
    speech.startsLater = true;
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();

    await listening(view);
    expect(view.result.current.listening).toBe("starting");
    act(() => latest().started?.());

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

  it("stops when the judge says so, keeping what was heard and giving nothing once the service has stopped", async () => {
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
    expect(view.onFinalAfterStop).not.toHaveBeenCalled();
    expect(view.onProblem).not.toHaveBeenCalled();
    expect(transcriber.stopTranscribingAsync).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.result.current.listening).toBe("off");
  });

  it("stopped part way, gives Speech's final form of the words being said, once, as dictation keeps them", async () => {
    givesToken();
    speech.stopsLater = true;
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();
    await listening(view);
    act(() => latest().transcribing?.(null, { result: { text: "what did" } }));
    const transcriber = latest();

    act(() => view.result.current.stop());
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.result.current.listening).toBe("off");
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "What did he say?" },
      })
    );
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "And then?" },
      })
    );
    act(() => transcriber.stopped?.());

    expect(view.onFinalAfterStop).toHaveBeenCalledExactlyOnceWith(
      "What did he say?"
    );
    expect(view.onDone).not.toHaveBeenCalled();
    expect(transcriber.close).toHaveBeenCalledOnce();
  });

  it("drops what Speech is finishing when typing or sending takes over", async () => {
    givesToken();
    speech.stopsLater = true;
    const { track, stream } = microphone();
    getUserMedia.mockResolvedValue(stream);
    const view = dictation();
    await listening(view);
    act(() => latest().transcribing?.(null, { result: { text: "what did" } }));
    const transcriber = latest();

    act(() => view.result.current.drop());
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "What did he say?" },
      })
    );

    expect(view.onFinalAfterStop).not.toHaveBeenCalled();
    expect(view.onDone).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(view.result.current.listening).toBe("off");
  });

  it("drops what Speech is finishing when typing takes over after the judge stopped", async () => {
    givesToken();
    speech.stopsLater = true;
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);
    const transcriber = latest();
    act(() => view.result.current.stop());

    act(() => view.result.current.drop());
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "What did he say?" },
      })
    );

    expect(view.onFinalAfterStop).not.toHaveBeenCalled();
  });

  it("drops what the last one was finishing once listening starts again", async () => {
    givesToken();
    speech.stopsLater = true;
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);
    const first = latest();
    act(() => view.result.current.stop());

    await listening(view);
    act(() =>
      first.transcribed?.(null, {
        result: { reason: 3, text: "What did he say?" },
      })
    );

    expect(view.onFinalAfterStop).not.toHaveBeenCalled();
    expect(speech.transcribers).toHaveLength(2);
    expect(view.result.current.listening).toBe("on");
  });

  it("gives nothing once the box has gone, not even what Speech was finishing", async () => {
    givesToken();
    speech.stopsLater = true;
    getUserMedia.mockResolvedValue(microphone().stream);
    const view = dictation();
    await listening(view);
    const transcriber = latest();
    act(() => view.result.current.stop());

    view.unmount();
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "What did he say?" },
      })
    );

    expect(view.onFinalAfterStop).not.toHaveBeenCalled();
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

  it.each([
    ["refused", () => tokenResponse({ error: "Switched off." }, 403)],
    ["not to be had", () => tokenResponse({ detail: "Failed" }, 500)],
    ["not a token", () => tokenResponse({ token: 7 })],
    ["not readable", () => new Response("<html>", { status: 200 })],
  ])("says dictation isn't working when the token is %s, without asking for the microphone", async (_case, response) => {
    recordingFetch.mockImplementation(async () => response());
    const view = dictation();

    await listening(view);

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(NOT_WORKING);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(view.result.current.listening).toBe("off");
  });

  it("says dictation isn't working when the token can't be asked for", async () => {
    recordingFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const view = dictation();

    await listening(view);

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(NOT_WORKING);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("says the judge is signed out when that's why there's no token, as a question would", async () => {
    recordingFetch.mockImplementation(async () =>
      tokenResponse({ detail: "Not signed in" }, 401)
    );
    const view = dictation();

    await listening(view);

    expect(view.onProblem).toHaveBeenCalledExactlyOnceWith(SIGNED_OUT);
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

  it("stopped while the token is coming, asks for no microphone once it comes", async () => {
    const view = dictation();
    const tokenComes = startingWithTokenToCome(view);

    act(() => view.result.current.stop());
    await tokenComes();

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(speech.transcribers).toEqual([]);
    expect(view.result.current.listening).toBe("off");
    expect(view.onProblem).not.toHaveBeenCalled();
  });

  it("gone while the token is coming, asks for no microphone once it comes", async () => {
    const view = dictation();
    const tokenComes = startingWithTokenToCome(view);

    view.unmount();
    await tokenComes();

    expect(getUserMedia).not.toHaveBeenCalled();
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
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(getUserMedia).toHaveBeenCalledOnce();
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

    expect(recordingFetch).toHaveBeenCalledOnce();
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

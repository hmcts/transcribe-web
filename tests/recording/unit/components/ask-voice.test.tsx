import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskPanel, type ShownPassage } from "@/components/ask/ask-panel";
import { type AskSource, SIGNED_OUT } from "@/lib/ask/answer";
import { BLOCKED, NOTHING_HEARD } from "@/lib/ask/use-ask-dictation";
import {
  answerAsItComes,
  answerResponse,
  apiSource,
  fakeMediaQueries,
} from "../ask-fixtures";

type Handler = (sender: unknown, event: unknown) => void;

interface FakeTranscriber {
  transcribing?: Handler;
  transcribed?: Handler;
  canceled?: Handler;
  startTranscribingAsync: ReturnType<typeof vi.fn>;
  stopTranscribingAsync: ReturnType<typeof vi.fn>;
}

const speech = vi.hoisted(() => ({
  transcribers: [] as FakeTranscriber[],
  stopsLater: false,
}));

vi.mock("microsoft-cognitiveservices-speech-sdk", () => {
  class ConversationTranscriber {
    stopped?: () => void;
    startTranscribingAsync = vi.fn((ok: () => void) => ok());
    stopTranscribingAsync = vi.fn((ok: () => void) => {
      if (speech.stopsLater) this.stopped = ok;
      else ok();
    });
    close = vi.fn();
    constructor() {
      speech.transcribers.push(this as unknown as FakeTranscriber);
    }
  }
  const config = () => ({
    enableDictation: vi.fn(),
    setProfanity: vi.fn(),
    setProperty: vi.fn(),
  });
  return {
    SpeechConfig: { fromEndpoint: vi.fn(config) },
    AudioConfig: { fromStreamInput: vi.fn(() => ({})) },
    ConversationTranscriber,
    ProfanityOption: { Raw: 2 },
    ResultReason: { NoMatch: 0, RecognizedSpeech: 3 },
    CancellationReason: { EndOfStream: 0, Error: 1 },
  };
});

// The token comes from here; questions go on to the fetch each test fakes.
const tokenFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/recording/browser-fetch", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/recording/browser-fetch")>();
  return {
    ...actual,
    recordingFetch: (input: string, init?: RequestInit) =>
      input.endsWith("/ask/speech-token")
        ? tokenFetch(input, init)
        : actual.recordingFetch(input, init),
  };
});

function tokenResponse(): Response {
  return new Response(
    JSON.stringify({
      token: "speech-token",
      endpoint: "https://benchnotes.example",
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ current: null }),
}));

const WIDE = "(min-width: 1280px)";
const NBSP = String.fromCodePoint(0xa0);
const ELLIPSIS = String.fromCodePoint(0x2026);
const DICTATE = "Dictate your question";
const STOP_DICTATING = "Stop dictating your question";

let media: ReturnType<typeof fakeMediaQueries>;
let fetchMock: ReturnType<typeof vi.fn>;
let getUserMedia: ReturnType<typeof vi.fn>;
let track: { stop: ReturnType<typeof vi.fn> };
const onShowPassage =
  vi.fn<(source: AskSource, play: boolean) => ShownPassage>();

function panel() {
  return render(
    <AskPanel
      hearingId="3f1d2c4b-0000-4000-8000-000000000001"
      caseReference="AB/12345/2026"
      transcriptReady
      severalDays={false}
      judgeMoveCount={{ current: 0 }}
      onShowPassage={onShowPassage}
      findReply={() => null}
      onStartAgain={vi.fn()}
    />
  );
}

function said(): string {
  const region = document.querySelector('[aria-live="polite"]');
  return (region?.textContent ?? "").replace(new RegExp(`${NBSP}$`), "");
}

const box = () =>
  screen.getByRole("textbox", {
    name: "Your question about this hearing",
  }) as HTMLTextAreaElement;
const microphone = () => screen.getByRole("button", { name: DICTATE });
const latest = () => speech.transcribers[speech.transcribers.length - 1];
const byBox = (text: string) =>
  within(box().closest("form") as HTMLElement).queryByText(text);

async function settled() {
  for (let turn = 0; turn < 3; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function dictate() {
  await act(async () => {
    fireEvent.click(microphone());
    await settled();
  });
}

function hear(text: string) {
  act(() => latest().transcribing?.(null, { result: { text } }));
}

function finish(text: string) {
  act(() => latest().transcribed?.(null, { result: { reason: 3, text } }));
}

beforeEach(() => {
  speech.transcribers.length = 0;
  speech.stopsLater = false;
  media = fakeMediaQueries({ [WIDE]: true });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
  tokenFetch.mockReset().mockImplementation(async () => tokenResponse());
  onShowPassage.mockReset();
  track = { stop: vi.fn() };
  getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track] });
  Object.defineProperty(navigator, "mediaDevices", {
    value: { getUserMedia },
    configurable: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("asking by voice (DIAAT-536)", () => {
  it("has a microphone in the question box that starts listening: the box says so, the button shows as pressed under the same name, and it says it's listening", async () => {
    panel();
    expect(microphone().getAttribute("aria-pressed")).toBe("false");
    expect(box().placeholder).toBe("Ask about this hearing");

    await dictate();

    expect(microphone().getAttribute("aria-pressed")).toBe("true");
    expect(microphone().getAttribute("title")).toBe(DICTATE);
    expect(screen.queryByRole("button", { name: STOP_DICTATING })).toBeNull();
    expect(box().placeholder).toBe(`Listening${ELLIPSIS}`);
    expect(said()).toBe("Listening");
    expect(latest().startTranscribingAsync).toHaveBeenCalledOnce();
  });

  it("says it's connecting, as dictation does, and only says it's listening once Speech is", async () => {
    let give: ((response: Response) => void) | undefined;
    tokenFetch.mockReturnValue(
      new Promise<Response>((resolve) => {
        give = resolve;
      })
    );
    panel();

    await dictate();
    expect(box().placeholder).toBe(`Connecting${ELLIPSIS}`);
    expect(microphone().getAttribute("aria-pressed")).toBe("true");
    expect(said()).not.toBe("Listening");
    await act(async () => {
      give?.(tokenResponse());
      await settled();
    });

    expect(box().placeholder).toBe(`Listening${ELLIPSIS}`);
    expect(said()).toBe("Listening");
  });

  it("says by the box that the judge is signed out, as a question would, rather than leaving the page", async () => {
    tokenFetch.mockImplementation(
      async () => new Response("{}", { status: 401 })
    );
    panel();

    await dictate();

    expect(byBox(SIGNED_OUT)).toBeTruthy();
    expect(said()).toBe(SIGNED_OUT);
    expect(microphone().getAttribute("aria-pressed")).toBe("false");
  });

  it("says it can be asked by voice before the first question", () => {
    panel();

    expect(screen.getByText(/Ask in your own words, or say it\./)).toBeTruthy();
  });

  it("fills the box as the judge speaks, sends nothing, then says what was dictated with focus in the box", async () => {
    panel();
    await dictate();

    hear("when did the");
    expect(box().value).toBe("when did the");
    microphone().focus();
    finish("When did the lorry arrive?");

    expect(box().value).toBe("When did the lorry arrive?");
    expect(document.activeElement).toBe(box());
    expect(said()).toBe(
      "Dictated: When did the lorry arrive? Press Enter to send."
    );
    expect(microphone().getAttribute("aria-pressed")).toBe("false");
    expect(box().placeholder).toBe("Ask about this hearing");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("leaves focus where the judge has gone on the page when speech ends", async () => {
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    panel();
    await dictate();
    hear("when did the");

    elsewhere.focus();
    finish("When did the lorry arrive?");

    expect(document.activeElement).toBe(elsewhere);
    expect(box().value).toBe("When did the lorry arrive?");
    expect(said()).toBe(
      "Dictated: When did the lorry arrive? Press Enter to send."
    );
    elsewhere.remove();
  });

  it("says Enter will send what was dictated once the answer being written has finished", async () => {
    fetchMock.mockReturnValueOnce(new Promise(() => undefined));
    panel();
    fireEvent.change(box(), { target: { value: "When did it start?" } });
    await act(async () => {
      fireEvent.keyDown(box(), { key: "Enter" });
    });
    await dictate();

    finish("And when did it end?");

    expect(said()).toBe(
      "Dictated: And when did it end? Press Enter to send it once this answer has finished."
    );
  });

  it("ends what was dictated with a full stop when it has none", async () => {
    panel();
    await dictate();

    finish("The lorry");

    expect(said()).toBe("Dictated: The lorry. Press Enter to send.");
  });

  it("sends what was dictated on Enter, as a typed question", async () => {
    fetchMock.mockResolvedValueOnce(answerResponse(["At nine."]));
    panel();
    await dictate();
    finish("When did the lorry arrive?");

    await act(async () => {
      fireEvent.keyDown(box(), { key: "Enter" });
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("heading", {
        name: "You asked: When did the lorry arrive?",
      })
    ).toBeTruthy();
  });

  it("puts what's said after what was typed", async () => {
    panel();
    fireEvent.change(box(), { target: { value: "On the second day, " } });
    await dictate();

    hear("who spoke");
    expect(box().value).toBe("On the second day, who spoke");
  });

  it("stops listening when selected again, keeps what was heard, and says so", async () => {
    panel();
    await dictate();
    hear("when did the");
    const transcriber = latest();

    fireEvent.click(microphone());

    expect(said()).toBe("Stopped dictating");
    expect(box().value).toBe("when did the");
    expect(microphone().getAttribute("aria-pressed")).toBe("false");
    expect(transcriber.stopTranscribingAsync).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("keeps Speech's final form of the words when stopped part way, as dictation does", async () => {
    speech.stopsLater = true;
    panel();
    await dictate();
    hear("when did the lorry arrive");
    const transcriber = latest();

    fireEvent.click(microphone());
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "When did the lorry arrive?" },
      })
    );

    expect(box().value).toBe("When did the lorry arrive?");
    expect(said()).toBe("Stopped dictating");
  });

  it("keeps what the judge typed after stopping over Speech's final form", async () => {
    speech.stopsLater = true;
    panel();
    await dictate();
    hear("when did the lorry arrive");
    const transcriber = latest();
    fireEvent.click(microphone());

    fireEvent.change(box(), { target: { value: "when did the van arrive" } });
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "When did the lorry arrive?" },
      })
    );

    expect(box().value).toBe("when did the van arrive");
  });

  it("keeps Speech's final form of the words when stopped before any were shown", async () => {
    speech.stopsLater = true;
    panel();
    await dictate();
    const transcriber = latest();

    fireEvent.click(microphone());
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "When did the lorry arrive?" },
      })
    );

    expect(box().value).toBe("When did the lorry arrive?");
  });

  it("puts Speech's final form after what was typed when stopped before any words were shown", async () => {
    speech.stopsLater = true;
    panel();
    fireEvent.change(box(), { target: { value: "On the second day, " } });
    await dictate();
    const transcriber = latest();

    fireEvent.click(microphone());
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "who spoke first?" },
      })
    );

    expect(box().value).toBe("On the second day, who spoke first?");
  });

  it("stops listening when the judge types, and says so", async () => {
    panel();
    await dictate();
    hear("when did");

    fireEvent.change(box(), { target: { value: "when did it" } });
    hear("when did the lorry");

    expect(box().value).toBe("when did it");
    expect(said()).toBe("Stopped dictating");
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("stops listening when the question is sent before speech ends", async () => {
    fetchMock.mockResolvedValueOnce(answerResponse(["At nine."]));
    panel();
    await dictate();
    hear("when did the lorry arrive");

    await act(async () => {
      fireEvent.keyDown(box(), { key: "Enter" });
    });
    finish("When did the lorry arrive?");

    expect(track.stop).toHaveBeenCalledOnce();
    expect(box().value).toBe("");
  });

  it("stops listening when a suggestion is asked, as a sent question does", async () => {
    fetchMock.mockReturnValueOnce(new Promise(() => undefined));
    panel();
    await dictate();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Play the break" }));
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(microphone().getAttribute("aria-pressed")).toBe("false");
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "a typed question is sent",
      async () => {
        fireEvent.change(box(), { target: { value: "Who was there?" } });
        await act(async () => {
          fireEvent.keyDown(box(), { key: "Enter" });
        });
      },
    ],
    [
      "a suggestion is asked",
      async () => {
        await act(async () => {
          fireEvent.click(
            screen.getByRole("button", { name: "Play the break" })
          );
        });
      },
    ],
  ])("leaves the box empty when Speech's final form comes after %s", async (_, askInstead) => {
    speech.stopsLater = true;
    fetchMock.mockReturnValueOnce(new Promise(() => undefined));
    panel();
    await dictate();
    const transcriber = latest();
    fireEvent.click(microphone());

    await askInstead();
    act(() =>
      transcriber.transcribed?.(null, {
        result: { reason: 3, text: "When did the lorry arrive?" },
      })
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(box().value).toBe("");
  });

  it("goes nowhere when an answer to play comes while the judge is dictating the next question", async () => {
    const answer = answerAsItComes();
    fetchMock.mockResolvedValueOnce(answer.response);
    panel();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Play the break" }));
    });
    await dictate();

    await act(async () => {
      answer.say({ type: "text", text: "At six [4]." });
      answer.say({
        type: "sources",
        sources: [apiSource(4, { speaker: "Ms Ashby", start_time: 893 })],
      });
      answer.say({ type: "done" });
      await settled();
    });

    expect(onShowPassage).not.toHaveBeenCalled();
    expect(microphone().getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the sheet open and listening when an answer to play comes while the judge is dictating, on a narrow window", async () => {
    media.set(WIDE, false);
    const answer = answerAsItComes();
    fetchMock.mockResolvedValueOnce(answer.response);
    panel();
    fireEvent.click(
      screen.getByRole("button", { name: /^Ask about this hearing/ })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Play the break" }));
    });
    await dictate();

    await act(async () => {
      answer.say({ type: "text", text: "At six [4]." });
      answer.say({
        type: "sources",
        sources: [apiSource(4, { speaker: "Ms Ashby", start_time: 893 })],
      });
      answer.say({ type: "done" });
      await settled();
    });

    expect(onShowPassage).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(track.stop).not.toHaveBeenCalled();
  });

  it("stops listening when Ask is minimised", async () => {
    panel();
    await dictate();
    const transcriber = latest();

    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));

    expect(transcriber.stopTranscribingAsync).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(said()).toBe("Ask minimised. Your conversation is kept.");
  });

  it("stops listening when the sheet is closed on a narrow window", async () => {
    media.set(WIDE, false);
    panel();
    fireEvent.click(
      screen.getByRole("button", { name: /^Ask about this hearing/ })
    );
    await dictate();

    fireEvent.keyDown(box(), { key: "Escape" });

    expect(track.stop).toHaveBeenCalledOnce();
  });

  it("says by the box why it can't listen, without marking the question wrong", async () => {
    getUserMedia.mockRejectedValue(
      new DOMException("denied", "NotAllowedError")
    );
    panel();

    await dictate();

    const problem = byBox(BLOCKED);
    expect(problem).toBeTruthy();
    expect(box().getAttribute("aria-describedby")).toContain(problem?.id);
    expect(box().getAttribute("aria-invalid")).toBeNull();
    expect(said()).toBe(BLOCKED);
    expect(microphone().getAttribute("aria-pressed")).toBe("false");
  });

  it("says nothing was heard when the judge says nothing, and clears that once they type", async () => {
    panel();
    await dictate();

    act(() => latest().canceled?.(null, { reason: 0 }));
    expect(byBox(NOTHING_HEARD)).toBeTruthy();

    fireEvent.change(box(), { target: { value: "W" } });
    expect(byBox(NOTHING_HEARD)).toBeNull();
    expect(box().getAttribute("aria-describedby")).not.toContain(" ");
  });

  it("clears a problem once listening starts again", async () => {
    getUserMedia.mockRejectedValueOnce(
      new DOMException("denied", "NotAllowedError")
    );
    panel();
    await dictate();

    await dictate();

    expect(byBox(BLOCKED)).toBeNull();
    expect(microphone().getAttribute("aria-pressed")).toBe("true");
  });

  it("has no microphone in a browser that can't give one", () => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: undefined,
      configurable: true,
    });
    panel();

    expect(screen.queryByRole("button", { name: DICTATE })).toBeNull();
    expect(screen.getByText(/Ask in your own words\. Every/)).toBeTruthy();
  });
});

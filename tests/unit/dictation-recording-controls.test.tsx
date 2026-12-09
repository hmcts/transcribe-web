import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LiveDictation from "@/components/audio/dictation/dictation";
import type {
  SectionedTranscript,
  SpeechDemoProps,
} from "@/components/audio/dictation/types";
import type { TranscriptionSegment } from "@/hooks/use-realtime-transcription";

const IDLE = { health: "idle", totalCollapses: 0 };

const speech = vi.hoisted(() => ({
  segments: [] as unknown[],
  error: null as string | null,
  session: { health: "idle", totalCollapses: 0 },
  connect: vi.fn(),
  disconnect: vi.fn(),
}));
vi.mock("@/hooks/use-realtime-transcription", () => ({
  useRealtimeTranscription: () => ({
    segments: speech.segments,
    error: speech.error,
    session: speech.session,
    connect: speech.connect,
    disconnect: speech.disconnect,
  }),
}));
const editor = vi.hoisted(() => ({ props: null as any }));
vi.mock("@/components/audio/dictation/transcript-editor", () => ({
  default: (props: any) => {
    editor.props = props;
    return <div />;
  },
}));
const demo = vi.hoisted(() => ({ prepopulate: false }));
vi.mock("@/lib/environment", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/environment")>()),
  shouldPrepopulateLocalDemoData: () => demo.prepopulate,
}));
const mockToast = vi.hoisted(() => ({ error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: mockToast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const signedIn = vi.hoisted(() => ({ user: null as { email: string } | null }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({ user: signedIn.user, loading: false }),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
  default: () => true,
}));

const EARLIER = {
  speaker: "Judge",
  text: "Dictated earlier.",
  timestamp: "09:00",
};

const finished = (
  id: string,
  text: string,
  speaker = "Guest-1"
): TranscriptionSegment => ({ id, speaker, text, isFinal: true });

function renderDictation(props: SpeechDemoProps = {}) {
  const onTranscriptChange = vi.fn();
  const view = () => (
    <LiveDictation
      hideForm
      onTranscriptChange={onTranscriptChange}
      {...props}
    />
  );
  const { rerender, unmount } = render(view());
  return {
    unmount,
    update: (change: () => void) => {
      change();
      rerender(view());
    },
    transcript: (): SectionedTranscript =>
      onTranscriptChange.mock.lastCall?.[0] ?? {},
  };
}

const banner = () => screen.getByTestId("record-alert-banner");

const entryCounts = (transcript: SectionedTranscript) =>
  Object.fromEntries(
    Object.entries(transcript).map(([section, entries]) => [
      section,
      entries?.length,
    ])
  );

beforeEach(() => {
  speech.connect.mockReset().mockResolvedValue(undefined);
  speech.disconnect.mockReset();
});

afterEach(() => {
  speech.segments = [];
  speech.error = null;
  speech.session = IDLE;
  signedIn.user = null;
  demo.prepopulate = false;
  vi.restoreAllMocks();
});

describe("LiveDictation's recording button", () => {
  it("starts a speech session", () => {
    renderDictation();

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));

    expect(speech.connect).toHaveBeenCalledTimes(1);
    expect(speech.disconnect).not.toHaveBeenCalled();
  });

  it("pauses the session it asked for, even while the session is reconnecting", () => {
    speech.session = { health: "recovering", totalCollapses: 1 };
    renderDictation();

    fireEvent.click(screen.getByRole("button", { name: "Pause recording" }));

    expect(speech.disconnect).toHaveBeenCalledTimes(1);
    expect(speech.connect).not.toHaveBeenCalled();
  });

  it("leaves starting and pausing to a page that toggles recording itself", () => {
    const onToggleRecording = vi.fn();
    renderDictation({ onToggleRecording });

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));

    expect(onToggleRecording).toHaveBeenCalledTimes(1);
    expect(speech.connect).not.toHaveBeenCalled();
  });

  it("says why recording could not start, and logs it", async () => {
    const refused = new Error("Microphone access was refused.");
    speech.connect.mockRejectedValueOnce(refused);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    renderDictation();

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));

    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(
        "Microphone access was refused."
      )
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Exception in startContinuousRecognition:",
      refused
    );
  });

  it("holds the button while the first connection is made, then offers a pause", () => {
    speech.session = { health: "starting", totalCollapses: 0 };
    const dictation = renderDictation();

    expect(
      screen
        .getByRole("button", { name: "Preparing..." })
        .hasAttribute("disabled")
    ).toBe(true);

    dictation.update(() => {
      speech.session = { health: "healthy", totalCollapses: 0 };
    });

    expect(
      screen
        .getByRole("button", { name: "Pause recording" })
        .hasAttribute("disabled")
    ).toBe(false);
  });

  it("ends its speech session when it leaves the page", () => {
    const dictation = renderDictation();

    dictation.unmount();

    expect(speech.disconnect).toHaveBeenCalledTimes(1);
  });

  it("says recording could not start when the failure gives no reason", async () => {
    speech.connect.mockRejectedValueOnce("closed");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderDictation();

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));

    await waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(
        "Failed to start transcription."
      )
    );
  });
});

describe("LiveDictation capturing speech", () => {
  it("labels the judge's speech with their name from their sign-in", () => {
    signedIn.user = { email: "sam.example@justice.example" };
    const dictation = renderDictation();
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));

    dictation.update(() => {
      speech.segments = [
        finished("seg-1", "The hearing is adjourned."),
        finished("seg-2", "Until tomorrow.", ""),
      ];
    });

    expect(dictation.transcript().background).toEqual([
      {
        speaker: "Judge S Example",
        text: "The hearing is adjourned.",
        timestamp: expect.any(String),
        timestampMs: expect.any(Number),
      },
      {
        speaker: "Judge S Example",
        text: "Until tomorrow.",
        timestamp: expect.any(String),
        timestampMs: expect.any(Number),
      },
    ]);
  });

  it("labels speech with the judge's name when it arrives after the page", () => {
    const dictation = renderDictation();
    dictation.update(() => {
      signedIn.user = { email: "sam.example@justice.example" };
    });

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    dictation.update(() => {
      speech.segments = [finished("seg-1", "The hearing is adjourned.")];
    });

    expect(dictation.transcript().background?.[0]?.speaker).toBe(
      "Judge S Example"
    );
  });

  it("labels speech as the judge's when their name is not known", () => {
    const dictation = renderDictation();

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    dictation.update(() => {
      speech.segments = [finished("seg-1", "The hearing is adjourned.")];
    });

    expect(dictation.transcript().background?.[0]?.speaker).toBe("Judge");
  });

  it("drops the line being said as soon as capture stops", () => {
    speech.session = { health: "healthy", totalCollapses: 0 };
    const dictation = renderDictation();
    dictation.update(() => {
      speech.segments = [
        {
          id: "seg-1",
          speaker: "Guest-1",
          text: "the claimant",
          isFinal: false,
        },
      ];
    });
    expect(editor.props.interimText).toBe("Judge: the claimant");

    dictation.update(() => {
      speech.session = { health: "recovering", totalCollapses: 1 };
    });

    expect(editor.props.interimText).toBe("");
    expect(editor.props.interimTargetSection).toBeNull();
    expect(editor.props.isListening).toBe(false);
  });

  it("drops the line being said when the judge pauses", () => {
    speech.session = { health: "recovering", totalCollapses: 1 };
    const dictation = renderDictation();
    dictation.update(() => {
      speech.segments = [
        {
          id: "seg-1",
          speaker: "Guest-1",
          text: "the claimant",
          isFinal: false,
        },
      ];
    });
    expect(editor.props.interimText).toBe("Judge: the claimant");

    fireEvent.click(screen.getByRole("button", { name: "Pause recording" }));

    expect(editor.props.interimText).toBe("");
    expect(editor.props.interimTargetSection).toBeNull();
  });

  it("shows only the latest speech in progress, not earlier speech Speech gave up on", () => {
    const dictation = renderDictation();

    dictation.update(() => {
      speech.segments = [
        { id: "seg-1", speaker: "Guest-1", text: "uh", isFinal: false },
        {
          id: "seg-2",
          speaker: "Guest-1",
          text: "the claimant",
          isFinal: false,
        },
      ];
    });

    expect(editor.props.interimText).toBe("Judge: the claimant");
    expect(editor.props.interimEarlier).toEqual([]);
    expect(dictation.transcript()).toEqual({
      background: [],
      evidence: [],
      facts: [],
    });
  });

  it("adds nothing for a result Speech finishes without text", () => {
    const dictation = renderDictation({
      initialSectionedTranscript: { background: [EARLIER] },
    });

    dictation.update(() => {
      speech.segments = [finished("seg-1", "   ")];
    });
    expect(dictation.transcript()).toEqual({ background: [EARLIER] });

    dictation.update(() => {
      speech.segments = [
        finished("seg-1", "   "),
        finished("seg-2", "The appeal is allowed."),
      ];
    });
    expect(
      dictation.transcript().background?.map((entry) => entry.text)
    ).toEqual(["Dictated earlier.", "The appeal is allowed."]);
  });

  it("starts from a list of entries as the first section's", () => {
    const dictation = renderDictation({ initialTranscript: [EARLIER] });

    expect(dictation.transcript()).toEqual({
      background: [EARLIER],
      evidence: [],
      facts: [],
    });
  });

  it("starts from the demo conversation where local demo data is on", () => {
    demo.prepopulate = true;
    const dictation = renderDictation();

    expect(entryCounts(dictation.transcript())).toEqual({
      background: 2,
      evidence: 2,
      facts: 2,
    });
  });

  it("takes an empty list of entries as no transcript", () => {
    demo.prepopulate = true;
    const dictation = renderDictation({ initialTranscript: [] });

    expect(entryCounts(dictation.transcript())).toEqual({
      background: 2,
      evidence: 2,
      facts: 2,
    });
  });
});

describe("LiveDictation telling the judge about the session", () => {
  it("logs a session error for diagnosis, and shows no toast for it (DIAAT-297)", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    speech.session = { health: "recovering", totalCollapses: 1 };
    const dictation = renderDictation();
    expect(consoleError).not.toHaveBeenCalled();

    dictation.update(() => {
      speech.error = "Error: ConnectionFailure - Connection was closed";
    });

    expect(consoleError).toHaveBeenCalledWith(
      "[speech] session error:",
      "Error: ConnectionFailure - Connection was closed"
    );
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it("says what was captured before the connection was lost", () => {
    speech.session = { health: "healthy", totalCollapses: 0 };
    const dictation = renderDictation({
      initialSectionedTranscript: { background: [EARLIER] },
    });

    dictation.update(() => {
      speech.segments = [finished("seg-1", "The witness was credible.")];
    });
    dictation.update(() => {
      speech.session = { health: "failed", totalCollapses: 3 };
    });

    expect(banner().textContent).toContain(
      "Anything said since the last line in your transcript is not being captured."
    );
  });

  it("does not count a restored draft as speech captured in the session", () => {
    speech.session = { health: "healthy", totalCollapses: 0 };
    const dictation = renderDictation({
      initialSectionedTranscript: { background: [EARLIER] },
    });

    dictation.update(() => {
      speech.session = { health: "failed", totalCollapses: 3 };
    });

    expect(banner().textContent).toContain(
      "Nothing from this session has been captured."
    );
  });

  it("counts only what the current session captured", () => {
    speech.session = { health: "healthy", totalCollapses: 0 };
    const dictation = renderDictation();
    dictation.update(() => {
      speech.segments = [finished("seg-1", "The witness was credible.")];
    });

    dictation.update(() => {
      speech.session = IDLE;
    });
    dictation.update(() => {
      speech.session = { health: "healthy", totalCollapses: 0 };
    });
    dictation.update(() => {
      speech.session = { health: "failed", totalCollapses: 3 };
    });

    expect(banner().textContent).toContain(
      "Nothing from this session has been captured."
    );
  });

  it("lets the judge dismiss the notice that recording resumed, until the next session", () => {
    speech.session = { health: "healthy", totalCollapses: 1 };
    const dictation = renderDictation();
    expect(banner().textContent).toContain(
      "Recording resumed after 1 interruption"
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss this message" })
    );
    expect(screen.queryByTestId("record-alert-banner")).toBeNull();

    dictation.update(() => {
      speech.session = { health: "recovering", totalCollapses: 2 };
    });
    expect(banner().getAttribute("data-kind")).toBe("speech-recovering");

    dictation.update(() => {
      speech.session = IDLE;
    });
    dictation.update(() => {
      speech.session = { health: "healthy", totalCollapses: 1 };
    });
    expect(banner().getAttribute("data-kind")).toBe("speech-interrupted");
  });

  it("reports the session to a page that shows its own banner, and lets it dismiss the notice", () => {
    speech.session = { health: "healthy", totalCollapses: 1 };
    const onSpeechSessionChange = vi.fn();
    renderDictation({ onSpeechSessionChange });

    expect(screen.queryByTestId("record-alert-banner")).toBeNull();
    const report = onSpeechSessionChange.mock.lastCall?.[0];
    expect(report).toEqual({
      session: speech.session,
      alert: expect.objectContaining({
        kind: "speech-interrupted",
        heading: "Recording resumed after 1 interruption",
      }),
      isCapturing: true,
      dismissAlert: expect.any(Function),
    });

    act(() => report.dismissAlert());

    expect(onSpeechSessionChange.mock.lastCall?.[0].alert).toBeNull();
  });
});

describe("LiveDictation's section tabs", () => {
  it("records into the section the judge picks", async () => {
    const user = userEvent.setup();
    const onActiveSectionChange = vi.fn();
    const dictation = renderDictation({ onActiveSectionChange });

    await user.click(screen.getByRole("tab", { name: "Evidence" }));

    expect(
      screen
        .getByRole("tab", { name: "Evidence" })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(onActiveSectionChange).toHaveBeenCalledTimes(1);
    expect(onActiveSectionChange).toHaveBeenCalledWith("evidence");
    expect(editor.props.activeSection).toBe("evidence");

    dictation.update(() => {
      speech.segments = [finished("seg-1", "The witness was credible.")];
    });
    expect(dictation.transcript().evidence?.map((entry) => entry.text)).toEqual(
      ["The witness was credible."]
    );
  });

  it("leaves the section to a page that chooses it", async () => {
    const user = userEvent.setup();
    const onActiveSectionChange = vi.fn();
    renderDictation({ activeSection: "background", onActiveSectionChange });

    await user.click(screen.getByRole("tab", { name: "Evidence" }));

    expect(onActiveSectionChange).toHaveBeenCalledWith("evidence");
    expect(
      screen
        .getByRole("tab", { name: "Background" })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(editor.props.activeSection).toBe("background");
  });

  it("switches section, without an error, for a page that does not listen for it", async () => {
    const user = userEvent.setup();
    const errors = vi.fn();
    window.addEventListener("error", errors);
    renderDictation();

    await user.click(screen.getByRole("tab", { name: "Evidence" }));
    window.removeEventListener("error", errors);

    expect(editor.props.activeSection).toBe("evidence");
    expect(errors).not.toHaveBeenCalled();
  });

  it("counts each section's entries on its tab", () => {
    renderDictation({
      initialSectionedTranscript: { background: [EARLIER, EARLIER] },
    });

    expect(screen.getByRole("tab", { name: /^Background\s*2$/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Evidence" })).toBeTruthy();
  });
});

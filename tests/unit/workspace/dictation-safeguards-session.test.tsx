import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastHost } from "@/components/ui/toast-host";
import { useDictationContext } from "@/components/workspace/dictation/dictation-context";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import {
  NOT_RECORDING_TITLE,
  useWorkspaceTitle,
} from "@/components/workspace/use-workspace-title";
import { apiClient } from "@/lib/api-client";

// DIAAT-547, workspace-15, Part B (items 3 and 4) and Part C (D34): the REAL speech component and
// the REAL realtime hook, mounted in the workspace's dictation, with only the Speech SDK and the
// token call doubled. Everything above the SDK (collapse counting, backoff, health, the no-speech
// watchdog, the alert copy, the banner, the dock, the title) is the shipped code, on fake timers.
//
// Part C is a record of what the page does today, not a fix (D34): see the decision file's
// findings F-1 (speech token) and F-2 (wake lock). The Speech SDK is a model of the service: an
// expired token ends the session with an authentication error. That is the finding's premise
// (Azure tokens last about 10 minutes); a real browser against the real service is the only proof.

const TOKEN_LIFETIME_MS = 10 * 60 * 1000;

interface FakeTranscriber {
  token: string;
  canceled?: (s: unknown, e: unknown) => void;
  sessionStarted?: (s: unknown, e: unknown) => void;
  sessionStopped?: (s: unknown, e: unknown) => void;
  transcribing?: (s: unknown, e: unknown) => void;
  transcribed?: (s: unknown, e: unknown) => void;
}

const fake = vi.hoisted(() => ({
  transcribers: [] as FakeTranscriber[],
  /** When each token was issued, by the fake clock. */
  mintedAt: new Map<string, number>(),
  tokensIssued: 0,
  /** Set to refuse the next token requests. */
  tokenFails: false,
  push: vi.fn(),
}));

vi.mock("microsoft-cognitiveservices-speech-sdk", () => {
  class ConversationTranscriber implements FakeTranscriber {
    token: string;
    canceled?: (s: unknown, e: unknown) => void;
    sessionStarted?: (s: unknown, e: unknown) => void;

    constructor(config: { authorizationToken?: string }) {
      this.token = config.authorizationToken ?? "";
      fake.transcribers.push(this);
    }

    startTranscribingAsync = vi.fn((onOk: () => void) => {
      onOk();
      setTimeout(() => this.sessionStarted?.(null, { sessionId: "s" }), 0);
      // The service ends a session whose token has run out.
      const issued = fake.mintedAt.get(this.token) ?? Date.now();
      setTimeout(
        () =>
          this.canceled?.(null, {
            reason: 1,
            errorCode: 1,
            errorDetails: "Authentication error: the token has expired",
          }),
        Math.max(0, issued + TOKEN_LIFETIME_MS - Date.now())
      );
    });
    stopTranscribingAsync = vi.fn((onOk: () => void) => onOk());
    close = vi.fn();
  }
  return {
    SpeechConfig: {
      fromEndpoint: vi.fn(() => ({
        setProperty: vi.fn(),
        enableDictation: vi.fn(),
        requestWordLevelTimestamps: vi.fn(),
        setProfanity: vi.fn(),
      })),
    },
    AudioConfig: { fromStreamInput: vi.fn(() => ({})) },
    ConversationTranscriber,
    OutputFormat: { Detailed: 1 },
    ProfanityOption: { Raw: 0 },
    ResultReason: { RecognizingSpeech: 2, RecognizedSpeech: 3, NoMatch: 0 },
    CancellationReason: { Error: 1, EndOfStream: 0 },
    CancellationErrorCode: { AuthenticationFailure: 1, ConnectionFailure: 7 },
  };
});

const telemetry = vi.hoisted(() => ({
  recordingRequested: vi.fn(),
  tokenFetched: vi.fn(),
  firstText: vi.fn(),
  segmentCaptured: vi.fn(),
  paused: vi.fn(),
  sessionStarted: vi.fn(),
  sessionStopped: vi.fn(),
  tornDown: vi.fn(),
  sessionCanceled: vi.fn(),
  sessionUnhealthy: vi.fn(),
  noSpeechCaptured: vi.fn(),
}));
vi.mock("@/lib/speech-session-telemetry", () => ({
  speechSessionTelemetry: telemetry,
}));

const drafts = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: drafts.get,
  putLiveDraft: drafts.put,
  deleteLiveDraft: drafts.del,
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fake.push }),
  useSearchParams: () => new URLSearchParams("mode=mic"),
}));
vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
  default: () => true,
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: null,
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useDictationEnabled: () => true,
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: () => <div>Notes editor</div>,
}));
vi.mock("@/components/audio/dictation/transcript-editor", () => ({
  default: ({ isListening }: { isListening: boolean }) => (
    <div data-testid="transcript-editor" data-listening={String(isListening)} />
  ),
}));
vi.mock("@/lib/environment", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/environment")>()),
  shouldPrepopulateLocalDemoData: () => false,
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/auth-utils", () => ({
  getAuthToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/live-draft-telemetry", () => ({
  liveDraftTelemetry: {
    saveFailed: vi.fn(),
    autosaveStalled: vi.fn(),
    saveRecovered: vi.fn(),
    restoreSucceeded: vi.fn(),
    restoreFailed: vi.fn(),
  },
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ setIsRecording: vi.fn() }),
}));

class ResizeObserverStub {
  observe() {
    // No-op for jsdom.
  }
  unobserve() {
    // No-op for jsdom.
  }
  disconnect() {
    // No-op for jsdom.
  }
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

let seenContext: ReturnType<typeof useDictationContext> = null;
function ContextProbe() {
  seenContext = useDictationContext();
  return null;
}
function ShellTitle() {
  useWorkspaceTitle(["Hearing", "Notes"]);
  return null;
}
function Workspace() {
  return (
    <WorkspaceExtrasProvider>
      <ShellTitle />
      <ToastHost />
      <DictationWorkspace layout="workspace" tab="notes">
        <ContextProbe />
      </DictationWorkspace>
    </WorkspaceExtrasProvider>
  );
}

const TRANSCRIPT = {
  background: [
    { speaker: "Judge", text: "Proceedings commenced", timestamp: "00:00" },
  ],
  evidence: [],
  facts: [],
};

/** Move the fake clock on, running what falls due, inside act so the page draws what it did. */
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
/** Long stretches in one-minute pieces, so the page is drawn between them as it would be. */
async function advanceInMinutes(ms: number) {
  for (let left = ms; left > 0; left -= 60_000)
    await advance(Math.min(left, 60_000));
}
const latest = () => fake.transcribers.at(-1) as FakeTranscriber;
/** The service delivers a finished utterance on the session that is up now. */
const say = (text: string) =>
  act(async () => {
    latest().transcribed?.(null, {
      sessionId: "s",
      result: { reason: 3, text, speakerId: "Guest-1" },
    });
  });
const collapse = () =>
  act(async () => {
    latest().canceled?.(null, {
      reason: 1,
      errorCode: 7,
      errorDetails: "Connection was closed by the remote host",
    });
  });
const record = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^(Record|Resume)/ }));
    await vi.advanceTimersByTimeAsync(10);
  });
const pause = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Pause/ }));
    await vi.advanceTimersByTimeAsync(10);
  });

const banner = () => screen.queryByTestId("record-alert-banner");
const kind = () => banner()?.getAttribute("data-kind") ?? null;
const status = () => screen.getByTestId("speech-status-label").textContent;

async function renderWorkspace() {
  const view = render(<Workspace />);
  await advance(10);
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  fake.transcribers = [];
  fake.mintedAt.clear();
  fake.tokensIssued = 0;
  fake.tokenFails = false;
  fake.push.mockClear();
  seenContext = null;
  drafts.get.mockReset().mockResolvedValue(null);
  drafts.put.mockReset().mockResolvedValue(undefined);
  drafts.del.mockReset().mockResolvedValue(undefined);
  vi.spyOn(apiClient, "getSpeechToken").mockImplementation((async () => {
    if (fake.tokenFails) {
      return { data: null, error: "Token service unavailable", status: 503 };
    }
    fake.tokensIssued += 1;
    const token = `token-${fake.tokensIssued}`;
    fake.mintedAt.set(token, Date.now());
    return {
      data: { token, endpoint: "https://speech.example/stt" },
      error: null,
      status: 200,
    };
  }) as never);
  (navigator as unknown as { mediaDevices: unknown }).mediaDevices = {
    getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [] }),
  };
  // The dock's level meter asks for the microphone too; jsdom has no audio graph to give it.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  document.title = "Before";
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------
describe("3. 90 seconds without speech", () => {
  it("says 'No speech has been recorded yet' at 90 seconds, not before, with the alarm in the title, and cannot be dismissed", async () => {
    await renderWorkspace();
    await record();
    expect(status()).toBe("Recording");
    await advance(89_000);
    expect(banner()).toBeNull();
    await advance(1_000);
    expect(kind()).toBe("speech-no-content");
    expect(screen.getByText("No speech has been recorded yet")).toBeTruthy();
    expect(banner()?.textContent).toMatch(/running for 90 seconds/);
    expect(banner()?.getAttribute("role")).toBe("alert");
    expect(
      screen.queryByRole("button", { name: "Dismiss this message" })
    ).toBeNull();
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    expect(telemetry.noSpeechCaptured).toHaveBeenCalledWith({
      elapsedSeconds: 90,
    });
  });

  it("clears when speech arrives, and never appears when speech came before 90 seconds", async () => {
    await renderWorkspace();
    await record();
    await advance(95_000);
    expect(kind()).toBe("speech-no-content");
    await say("Now speaking");
    expect(banner()).toBeNull();
    expect(document.title).not.toBe(NOT_RECORDING_TITLE);

    // A fresh recording where speech comes at 30 seconds: quiet at two minutes.
    await pause();
    await record();
    await advance(30_000);
    await say("More words");
    await advance(120_000);
    expect(banner()).toBeNull();
  });

  it("is not masked by a restored draft: the check counts this session's speech, not the restored words", async () => {
    drafts.get.mockResolvedValue({
      transcript: TRANSCRIPT,
      form_data: {},
      saved_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    });
    await renderWorkspace();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });
    expect(seenContext?.hasDictation).toBe(true);
    expect(seenContext?.wordCount).toBe(2);

    await record();
    await advance(89_000);
    expect(banner()).toBeNull();
    await advance(1_000);
    expect(kind()).toBe("speech-no-content");
    await say("New words");
    expect(banner()).toBeNull();
    expect(seenContext?.wordCount).toBe(4);
  });
});

// ---------------------------------------------------------------------------------------------
describe("4. reconnecting, collapse threshold and recovery on the real hook", () => {
  it("shows 'Reconnecting — pause before you continue' after a drop, then 'Recording resumed after 1 interruption' once the session is back", async () => {
    await renderWorkspace();
    await record();
    await say("Words before the drop");
    await collapse();
    expect(kind()).toBe("speech-recovering");
    expect(
      screen.getByText("Reconnecting — pause before you continue")
    ).toBeTruthy();
    expect(status()).toBe("Reconnecting — not recording");
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    expect(
      screen.queryByRole("button", { name: "Dismiss this message" })
    ).toBeNull();

    await advance(1_000);
    expect(status()).toBe("Recording");
    expect(kind()).toBe("speech-interrupted");
    expect(
      screen.getByText("Recording resumed after 1 interruption")
    ).toBeTruthy();
    expect(banner()?.getAttribute("role")).toBe("status");
    expect(document.title).not.toBe(NOT_RECORDING_TITLE);
    // Words said after the drop are kept, with those before it.
    await say("Words after");
    expect(seenContext?.wordCount).toBe(6);
    // Dismissible, once it has passed.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Dismiss this message" })
      );
    });
    expect(banner()).toBeNull();
  });

  it("calls the session failed at the third collapse inside the window: 'Your dictation is not being recorded', Not recording", async () => {
    await renderWorkspace();
    await record();
    await say("Some words");
    await collapse();
    await advance(1_000);
    await collapse();
    expect(kind()).toBe("speech-recovering");
    await advance(2_000);
    await collapse();

    expect(kind()).toBe("speech-failed");
    expect(
      screen.getByText("Your dictation is not being recorded")
    ).toBeTruthy();
    expect(status()).toBe("Not recording");
    expect(banner()?.textContent).toMatch(/Anything said since the last line/);
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    expect(
      screen.queryByRole("button", { name: "Dismiss this message" })
    ).toBeNull();
    expect(telemetry.sessionUnhealthy).toHaveBeenCalledTimes(1);

    // It keeps trying behind the banner: once the window has passed with a session up, it recovers.
    await advance(8_000);
    expect(status()).toBe("Not recording");
    await advance(125_000);
    expect(status()).toBe("Recording");
    expect(banner()?.textContent).toMatch(
      /Recording resumed after 3 interruptions/
    );
  });

  it("two collapses are not yet a failure", async () => {
    await renderWorkspace();
    await record();
    await say("Some words");
    await collapse();
    await advance(1_000);
    await collapse();
    await advance(2_000);
    expect(kind()).toBe("speech-interrupted");
    expect(banner()?.textContent).toMatch(/2 interruptions/);
    expect(telemetry.sessionUnhealthy).not.toHaveBeenCalled();
  });

  it("after a failed session is paused, 'Recording failed during this session' stays; a new recording clears it", async () => {
    await renderWorkspace();
    await record();
    await say("Some words");
    await collapse();
    await advance(1_000);
    await collapse();
    await advance(2_000);
    await collapse();
    expect(kind()).toBe("speech-failed");
    await pause();
    expect(kind()).toBe("speech-failed-earlier");
    expect(
      screen.getByText("Recording failed during this session")
    ).toBeTruthy();
    expect(document.title).not.toBe(NOT_RECORDING_TITLE);
    await record();
    await advance(10);
    expect(banner()).toBeNull();
  });

  it("a token request that is refused is a collapse like any other: the judge is told, not left on a green screen", async () => {
    await renderWorkspace();
    fake.tokenFails = true;
    await record();
    await advance(1);
    expect(["speech-recovering", "speech-failed"]).toContain(kind());
    expect(status()).not.toMatch(/^Recording/);
    expect(telemetry.tokenFetched).toHaveBeenCalledWith(
      expect.objectContaining({ ok: false })
    );
  });
});

// ---------------------------------------------------------------------------------------------
describe("Part C (i): a session longer than ten minutes and the speech token (finding F-1)", () => {
  it("fetches one token when recording starts and none while the session runs: the token is never renewed in a running session", async () => {
    await renderWorkspace();
    await record();
    await say("Opening words");
    expect(apiClient.getSpeechToken).toHaveBeenCalledTimes(1);
    await advanceInMinutes(9 * 60_000 + 59_000);
    expect(apiClient.getSpeechToken).toHaveBeenCalledTimes(1);
    expect(fake.transcribers).toHaveLength(1);
    expect(status()).toBe("Recording");
    expect(banner()).toBeNull();
  });

  it("at ten minutes, with the token expired, the session ends, the hook fetches a new token and the page recovers within a second, with the notice shown", async () => {
    await renderWorkspace();
    await record();
    await say("Opening words");
    await advanceInMinutes(9 * 60_000 + 59_000);

    // Ten minutes: the service refuses the old token.
    await advance(1_100);
    expect(kind()).toBe("speech-recovering");
    expect(status()).toBe("Reconnecting — not recording");
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    expect(telemetry.sessionCanceled).toHaveBeenCalledWith(
      expect.objectContaining({
        cancellation: expect.objectContaining({
          reason: "Error",
          errorCode: "AuthenticationFailure",
        }),
      })
    );

    await advance(1_000);
    // A new token, a new session, capturing again.
    expect(apiClient.getSpeechToken).toHaveBeenCalledTimes(2);
    expect(fake.transcribers).toHaveLength(2);
    expect(status()).toBe("Recording");
    expect(kind()).toBe("speech-interrupted");
    expect(
      screen.getByText("Recording resumed after 1 interruption")
    ).toBeTruthy();
    expect(banner()?.textContent).toMatch(
      /Speech during the interruption was not captured/
    );

    // What is said now is captured, on top of what was said before.
    await say("Words after the new token");
    expect(seenContext?.wordCount).toBe(7);
  });

  it("over twenty-five minutes it happens at about every ten: three tokens, two interruptions, one notice each time, and nothing lost that was said while connected", async () => {
    await renderWorkspace();
    await record();
    await say("Opening words");
    await advanceInMinutes(10 * 60_000 + 2_000);
    await say("Middle words");
    await advanceInMinutes(10 * 60_000);
    await say("Later words");
    await advanceInMinutes(5 * 60_000);

    expect(apiClient.getSpeechToken).toHaveBeenCalledTimes(3);
    expect(telemetry.sessionCanceled).toHaveBeenCalledTimes(2);
    expect(status()).toBe("Recording");
    expect(kind()).toBe("speech-interrupted");
    expect(banner()?.textContent).toMatch(
      /Recording resumed after 2 interruptions/
    );
    expect(telemetry.sessionUnhealthy).not.toHaveBeenCalled();
    expect(seenContext?.wordCount).toBe(6);
  });

  it("if the service is down when the token runs out, the page says so (not recording) and keeps trying", async () => {
    await renderWorkspace();
    await record();
    await say("Opening words");
    await advanceInMinutes(9 * 60_000 + 59_000);
    fake.tokenFails = true;
    await advance(1_100);
    expect(kind()).toBe("speech-recovering");
    await advance(5_000);
    expect(["speech-recovering", "speech-failed"]).toContain(kind());
    expect(status()).not.toMatch(/^Recording/);
    fake.tokenFails = false;
    // Back, though the page keeps saying so only once the collapse window (two minutes) has
    // passed: three collapses in it are a failed session however the next one goes.
    await advance(130_000);
    expect(status()).toBe("Recording");
    expect(kind()).toBe("speech-interrupted");
  });
});

// ---------------------------------------------------------------------------------------------
describe("Part C (ii): the screen wake lock (finding F-2)", () => {
  const WAKE_LOCK_FREE_ROOTS = [
    "app",
    "components",
    "hooks",
    "lib",
    "providers",
  ];

  function sourcesMentioningWakeLock(dir: string): string[] {
    const found: string[] = [];
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        found.push(...sourcesMentioningWakeLock(path));
      } else if (
        /\.(ts|tsx)$/.test(name) &&
        /wakeLock|wake-lock/i.test(readFileSync(path, "utf8"))
      ) {
        found.push(path);
      }
    }
    return found;
  }

  it("requests no wake lock in a recording that runs past ten minutes", async () => {
    const release = vi.fn();
    const request = vi.fn().mockResolvedValue({ release });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request },
    });
    try {
      await renderWorkspace();
      await record();
      await say("Opening words");
      await advanceInMinutes(12 * 60_000);
      expect(status()).toBe("Recording");
      // A screen that dims or locks on a laptop can suspend the tab, and with it the dictation:
      // nothing asks the browser to keep it awake.
      expect(request).not.toHaveBeenCalled();
    } finally {
      delete (navigator as { wakeLock?: unknown }).wakeLock;
    }
  });

  it("has no wake lock code anywhere in the app (removed with use-wake-lock.ts, DIAAT-409); a fix is its own ticket and turns this test round", () => {
    const roots = WAKE_LOCK_FREE_ROOTS.map((root) => join(process.cwd(), root));
    expect(roots.flatMap(sourcesMentioningWakeLock)).toEqual([]);
  });
});

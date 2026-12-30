import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastHost } from "@/components/ui/toast-host";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import { PAUSE_SETTLE_MS } from "@/components/workspace/dictation/recording-leave-guard";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import {
  NOT_RECORDING_TITLE,
  useWorkspaceTitle,
} from "@/components/workspace/use-workspace-title";
import type { SpeechSessionState } from "@/hooks/use-realtime-transcription";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { LiveDraftError } from "@/lib/live-draft-errors";
import { describeSpeechAlert } from "@/lib/speech-alerts";
import type { AvailableTemplate } from "@/lib/templates-api";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-547, workspace-15, Part B (D34): every safeguard DIAAT-297 (capture) and DIAAT-296 (saving)
// delivered, asserted on the new workspace: `DictationWorkspace layout="workspace"`, the one
// dictation above the Notes and Details tabs, with its dock and the shell's title. The words are
// the live ones (SD-5), not the prototype's. The speech component is a stand-in that reports what
// the real one would; `dictation-safeguards-session.test.tsx` runs the real component and hook
// for what depends on time (90 seconds, collapse threshold, a ten minute session).
// Numbers in the names are the items of the S-3.12 checklist in specs/workspace.md, unit 15.

const h = vi.hoisted(() => ({
  setIsRecording: vi.fn(),
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  fetchTemplates: vi.fn(),
  speech: { current: null as any },
  speechMounts: { current: 0 },
  speechUnmounts: { current: 0 },
  dictationEnabled: { current: true },
  push: vi.fn(),
  clipboardText: vi.fn(),
}));

waitForToastsToGo();

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  useSearchParams: () => new URLSearchParams("mode=mic"),
}));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: null,
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useDictationEnabled: () => h.dictationEnabled.current,
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: () => <div>Notes editor</div>,
}));
vi.mock("@/components/audio/dictation", () => ({
  SpeechDemo: (props: any) => {
    h.speech.current = props;
    useEffect(() => {
      h.speechMounts.current += 1;
      return () => {
        h.speechUnmounts.current += 1;
      };
    }, []);
    return <div>Transcript area</div>;
  },
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: h.fetchTemplates,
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
  useTranscripts: () => ({ setIsRecording: h.setIsRecording }),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
}));
vi.mock("@/lib/dictation-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dictation-copy")>()),
  copyToClipboard: (text: string) => {
    h.clipboardText(text);
    return Promise.resolve();
  },
}));

// Radix Select and Checkbox use DOM APIs jsdom does not have.
Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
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

const TRANSCRIPT = {
  background: [
    { speaker: "Judge", text: "Proceedings commenced", timestamp: "00:00" },
  ],
  evidence: [],
  facts: [],
};
const savedMinutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60 * 1000).toISOString();
const SAVED_RECENTLY = savedMinutesAgo(5);

const JUDGMENT: AvailableTemplate = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Judgment",
  service: null,
  fields: [
    {
      tag: "Reference",
      label: "Case number",
      type: "text",
      required: true,
      options: [],
    },
  ],
};

type Tab = "notes" | "details";
const HEARING_TITLE = "Hearing";
const TAB_TITLE = { notes: "Notes", details: "Details" } as const;
const WORKSPACE_TITLE = (tab: Tab) =>
  `${HEARING_TITLE} – ${TAB_TITLE[tab]} – BenchNotes`;

/** The shell's one title hook, as `HearingWorkspace` calls it. */
function ShellTitle({ tab }: { tab: Tab }) {
  useWorkspaceTitle([HEARING_TITLE, TAB_TITLE[tab]]);
  return null;
}

function Workspace({ tab }: { tab: Tab }) {
  return (
    <WorkspaceExtrasProvider>
      <ShellTitle tab={tab} />
      <ToastHost />
      {/* Links of the app's chrome, for the leave guards. */}
      <nav aria-label="Elsewhere">
        <a href="/help">Help</a>
        <a href="/hearings">Hearings</a>
        <a href="/hearing/current/details">Details tab</a>
        <a href="/hearing/current/notes">Notes tab</a>
      </nav>
      <DictationWorkspace layout="workspace" tab={tab}>
        <p>the tab body</p>
      </DictationWorkspace>
    </WorkspaceExtrasProvider>
  );
}

const HEALTHY: SpeechSessionState = {
  health: "healthy",
  collapsesInWindow: 0,
  totalCollapses: 0,
  lastCancellation: null,
};
const RECOVERING: SpeechSessionState = {
  ...HEALTHY,
  health: "recovering",
  collapsesInWindow: 1,
  totalCollapses: 1,
};
const FAILED: SpeechSessionState = {
  ...HEALTHY,
  health: "failed",
  collapsesInWindow: 3,
  totalCollapses: 3,
};
const IDLE: SpeechSessionState = { ...HEALTHY, health: "idle" };

/** What the real speech component reports up (`onSpeechSessionChange`): the verdict, ready made. */
async function reportSpeech(
  session: SpeechSessionState,
  {
    hasCapturedSpeech = false,
    noSpeechWarning = false,
    totalCollapses = session.totalCollapses,
    dismissAlert = vi.fn(),
  }: {
    hasCapturedSpeech?: boolean;
    noSpeechWarning?: boolean;
    totalCollapses?: number;
    dismissAlert?: () => void;
  } = {}
) {
  await act(async () => {
    h.speech.current.onSpeechSessionChange({
      session: { ...session, totalCollapses },
      alert: describeSpeechAlert({
        health: session.health,
        totalCollapses,
        hasCapturedSpeech,
        noSpeechWarning,
        noSpeechThresholdSeconds: 90,
      }),
      isCapturing: session.health === "healthy",
      dismissAlert,
    });
  });
}

const dictate = (transcript: object = TRANSCRIPT) =>
  act(async () => {
    h.speech.current.onTranscriptChange(transcript);
  });
const press = (name: RegExp | string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const startRecording = () => press(/^(Record|Resume)/);
const pauseRecording = () => press(/^Pause/);
const flush = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  });

async function renderWorkspace(
  tab: Tab = "notes",
  templates: AvailableTemplate[] = []
) {
  h.fetchTemplates.mockResolvedValue(templates);
  const view = render(<Workspace tab={tab} />);
  // No waitFor: it polls on a timer, which a test using fake timers has taken away.
  await flush();
  expect(h.fetchTemplates).toHaveBeenCalled();
  expect(h.getLiveDraft).toHaveBeenCalled();
  return view;
}

const banner = () => screen.queryByTestId("record-alert-banner");
const kindOnShow = () => banner()?.getAttribute("data-kind") ?? null;
const dismissButton = () =>
  screen.queryByRole("button", { name: "Dismiss this message" });
const speechLabel = () => screen.getByTestId("speech-status-label");

beforeEach(() => {
  h.setIsRecording.mockClear();
  h.push.mockClear();
  h.clipboardText.mockClear();
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.fetchTemplates.mockReset();
  h.speech.current = null;
  h.speechMounts.current = 0;
  h.speechUnmounts.current = 0;
  h.dictationEnabled.current = true;
  document.title = "Before";
  window.history.replaceState(null, "", "/hearing/current/notes");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------
describe("1. the tab title alarm", () => {
  it.each([
    ["speech-failed", FAILED, {}],
    ["speech-recovering", RECOVERING, {}],
    ["speech-no-content", HEALTHY, { noSpeechWarning: true }],
  ] as const)("is '⚠ NOT RECORDING — check now' while the alert is %s, and the tab's title returns when it clears", async (kind, session, extra) => {
    await renderWorkspace();
    expect(document.title).toBe(WORKSPACE_TITLE("notes"));
    await startRecording();
    await reportSpeech(session, extra);

    expect(kindOnShow()).toBe(kind);
    // The live words, with the em dash (SD-5): the prototype's en dash is not used.
    expect(NOT_RECORDING_TITLE).toBe("⚠ NOT RECORDING — check now");
    expect(document.title).toBe(NOT_RECORDING_TITLE);

    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    expect(banner()).toBeNull();
    expect(document.title).toBe(WORKSPACE_TITLE("notes"));
  });

  it("is not put in the title by the other alerts (an interruption that has passed, a failing save)", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true, totalCollapses: 1 });
    expect(kindOnShow()).toBe("speech-interrupted");
    expect(document.title).toBe(WORKSPACE_TITLE("notes"));
  });

  it("is the same title on Details, and survives moving between Notes and Details (11)", async () => {
    const view = await renderWorkspace("details");
    await startRecording();
    await reportSpeech(FAILED);
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    view.rerender(<Workspace tab="notes" />);
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    view.rerender(<Workspace tab="details" />);
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    expect(document.title).toBe(WORKSPACE_TITLE("details"));
  });
});

// ---------------------------------------------------------------------------------------------
describe("2. the alert banner", () => {
  it("is role=alert and assertive for errors, role=status and polite for warnings", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(FAILED);
    expect(banner()?.getAttribute("role")).toBe("alert");
    expect(banner()?.getAttribute("aria-live")).toBe("assertive");
    expect(banner()?.getAttribute("data-severity")).toBe("error");

    await reportSpeech(HEALTHY, { hasCapturedSpeech: true, totalCollapses: 1 });
    expect(kindOnShow()).toBe("speech-interrupted");
    expect(banner()?.getAttribute("role")).toBe("status");
    expect(banner()?.getAttribute("aria-live")).toBe("polite");
    expect(banner()?.getAttribute("data-severity")).toBe("warning");
  });

  it("cannot be dismissed while capture is being lost: not failed, not recovering, not the no-speech warning", async () => {
    await renderWorkspace();
    await startRecording();
    for (const [session, extra] of [
      [FAILED, {}],
      [RECOVERING, {}],
      [HEALTHY, { noSpeechWarning: true }],
    ] as const) {
      await reportSpeech(session, extra);
      expect(banner()).not.toBeNull();
      expect(dismissButton()).toBeNull();
    }
  });

  it("is full width, not a toast, and drawn above the dock for Notes and for Details", async () => {
    const view = await renderWorkspace("notes");
    await startRecording();
    await reportSpeech(FAILED);
    for (const tab of ["notes", "details"] as const) {
      view.rerender(<Workspace tab={tab} />);
      const shown = banner() as HTMLElement;
      expect(shown).not.toBeNull();
      // Not the toast region; as wide as its column (the shared banner's `w-full`).
      expect(shown.closest("#toasts")).toBeNull();
      expect(shown.className).toMatch(/\bw-full\b/);
      // Above the tab body and the dock in the page, and not inside the dock.
      const dock = screen.getByRole("region", { name: "Dictation controls" });
      expect(dock.contains(shown)).toBe(false);
      expect(
        shown.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        shown.compareDocumentPosition(screen.getByText("the tab body")) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  // F-3 (workspace-15 decision file): the workspace scrolls as one page, so the banner sticks under
  // the app header as `DictationSwitchedOff` does: a judge who has scrolled down a long Notes tab
  // still sees it.
  it("stays in view while the judge scrolls a long Notes tab: it is sticky, on both tabs", async () => {
    const view = await renderWorkspace("notes");
    await startRecording();
    await reportSpeech(FAILED);
    for (const tab of ["notes", "details"] as const) {
      view.rerender(<Workspace tab={tab} />);
      const shown = banner() as HTMLElement;
      expect(shown.className).toMatch(/\bsticky\b/);
      expect(shown.className).toContain("top-[var(--pinned-top)]");
      expect(shown.className).toMatch(/\bz-50\b/);
    }
  });

  it("cannot be dismissed while saving is failing or the sign-in has expired (also checked in 6)", async () => {
    vi.useFakeTimers();
    h.putLiveDraft.mockRejectedValue(new LiveDraftError("auth", "no", 401));
    await renderWorkspace();
    await dictate();
    await startRecording();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    expect(kindOnShow()).toBe("auth-expired");
    expect(dismissButton()).toBeNull();
  });

  it("lets a failed restore lookup be dismissed, as live does (nothing is being lost at that moment)", async () => {
    // The checklist lists `draft-restore-failed` among the undismissible ones; the live alert and
    // its live test say the opposite (BD-workspace-15-2). Live wins.
    h.getLiveDraft.mockRejectedValue(new LiveDraftError("server", "boom", 500));
    await renderWorkspace();
    await waitFor(() => expect(kindOnShow()).toBe("draft-restore-failed"));
    await act(async () => {
      fireEvent.click(dismissButton() as HTMLElement);
    });
    expect(banner()).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("4. reconnecting, interruptions and the notices that outlast a pause", () => {
  it("says 'Reconnecting — pause before you continue' while the session is dropped", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(RECOVERING);
    expect(kindOnShow()).toBe("speech-recovering");
    expect(
      within(banner() as HTMLElement).getByText(
        "Reconnecting — pause before you continue"
      )
    ).toBeTruthy();
    expect(banner()?.textContent).toMatch(/Speech is not being recorded/);
  });

  it("says 'Recording resumed after 1 interruption', then '2 interruptions', and the notice can be dismissed", async () => {
    await renderWorkspace();
    await startRecording();
    const dismissAlert = vi.fn();
    await reportSpeech(HEALTHY, {
      hasCapturedSpeech: true,
      totalCollapses: 1,
      dismissAlert,
    });
    expect(banner()?.textContent).toMatch(
      /Recording resumed after 1 interruption(?!s)/
    );
    await reportSpeech(HEALTHY, {
      hasCapturedSpeech: true,
      totalCollapses: 2,
      dismissAlert,
    });
    expect(banner()?.textContent).toMatch(
      /Recording resumed after 2 interruptions/
    );
    await act(async () => {
      fireEvent.click(dismissButton() as HTMLElement);
    });
    expect(dismissAlert).toHaveBeenCalledTimes(1);
  });

  it("after a pause, 'Recording failed during this session' persists, can be dismissed, and clears when a new recording starts", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(FAILED);
    await pauseRecording();
    await reportSpeech(IDLE);

    expect(kindOnShow()).toBe("speech-failed-earlier");
    expect(
      screen.getByText("Recording failed during this session")
    ).toBeTruthy();
    expect(banner()?.textContent).toMatch(
      /Check the transcript before you submit/
    );
    expect(document.title).toBe(WORKSPACE_TITLE("notes"));

    await act(async () => {
      fireEvent.click(dismissButton() as HTMLElement);
    });
    expect(banner()).toBeNull();

    // And the other way: not dismissed, cleared by a new recording.
    await startRecording();
    await reportSpeech(FAILED);
    await pauseRecording();
    await reportSpeech(IDLE);
    expect(kindOnShow()).toBe("speech-failed-earlier");
    await startRecording();
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    expect(banner()).toBeNull();
  });

  it("after a pause, 'Nothing was recorded during this session' persists while the transcript is empty, can be dismissed and clears when speech arrives", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(HEALTHY, { noSpeechWarning: true });
    expect(kindOnShow()).toBe("speech-no-content");
    await pauseRecording();
    await reportSpeech(IDLE);

    expect(kindOnShow()).toBe("speech-no-content-earlier");
    expect(
      screen.getByText("Nothing was recorded during this session")
    ).toBeTruthy();
    // The cause is not known, so it does not say the connection was lost.
    expect(banner()?.textContent).not.toMatch(/connection/i);

    await dictate();
    expect(banner()).toBeNull();

    // Dismissed, when speech has not arrived.
    await startRecording();
    await dictate({ background: [], evidence: [], facts: [] });
    await reportSpeech(HEALTHY, { noSpeechWarning: true });
    await pauseRecording();
    await reportSpeech(IDLE);
    expect(kindOnShow()).toBe("speech-no-content-earlier");
    await act(async () => {
      fireEvent.click(dismissButton() as HTMLElement);
    });
    expect(banner()).toBeNull();
  });

  it("restoring a draft changes nothing about the alert: the no-speech verdict is still the component's, counted from this recording (the real count is in the session file)", async () => {
    h.getLiveDraft.mockResolvedValue({
      transcript: TRANSCRIPT,
      form_data: {},
      saved_at: SAVED_RECENTLY,
    });
    await renderWorkspace();
    await waitFor(() => screen.getByRole("button", { name: "Restore" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });
    // The restored words are what the speech component starts from; the alert still arrives.
    expect(h.speech.current.initialSectionedTranscript.background).toEqual(
      TRANSCRIPT.background
    );
    await startRecording();
    await reportSpeech(HEALTHY, { noSpeechWarning: true });
    expect(kindOnShow()).toBe("speech-no-content");
  });
});

// ---------------------------------------------------------------------------------------------
describe("5. the dock never says Recording when nothing is captured", () => {
  const barHeights = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-testid=dock-meter] i")
    ).map((bar) => bar.style.height);

  it("says 'Starting…' before the session has reported, 'Recording' only once it is healthy", async () => {
    await renderWorkspace();
    expect(speechLabel().textContent).toBe("Not recording");
    await startRecording();
    expect(speechLabel().textContent).toBe("Starting…");
    expect(speechLabel().textContent).not.toMatch(/^Recording/);
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    expect(speechLabel().textContent).toMatch(/^Recording/);
  });

  it("says 'Reconnecting — not recording' and 'Not recording' while the session is down, in words and as a warning", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(RECOVERING);
    expect(speechLabel().textContent).toBe("Reconnecting — not recording");
    expect(speechLabel().getAttribute("data-tone")).toBe("warning");
    await reportSpeech(FAILED);
    expect(speechLabel().textContent).toBe("Not recording");
    expect(speechLabel().getAttribute("data-tone")).toBe("warning");
    expect(speechLabel().textContent).not.toMatch(/^Recording/);
  });

  it("keeps the level meter bars at their floor (4 px) and claims no live microphone while the session is down", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(FAILED);
    const heights = barHeights();
    expect(heights).toHaveLength(14);
    expect(new Set(heights)).toEqual(new Set(["4px"]));
    // The workspace has no animated microphone of its own (the dock's meter replaces it, workspace-14):
    // there is no icon that could show the recording state, and the struck-through one is /record's.
    expect(
      screen.queryByRole("img", { name: /microphone recording/i })
    ).toBeNull();
    expect(
      screen.queryByRole("img", { name: /microphone not recording/i })
    ).toBeNull();
  });

  it("holds the timer while the session is down, and runs it while speech is captured", async () => {
    vi.useFakeTimers();
    await renderWorkspace();
    await startRecording();
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    const timer = screen.getByRole("timer", { name: "Recording time" });
    expect(timer.textContent).toBe("00:03");
    await reportSpeech(FAILED);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(timer.textContent).toBe("00:03");
  });

  it("is not recording once paused: 'Paused', and Resume", async () => {
    await renderWorkspace();
    await startRecording();
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    await pauseRecording();
    expect(speechLabel().textContent).toBe("Paused");
    expect(screen.getByRole("button", { name: /^Resume/ })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
describe("6. autosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  /** Dictate something, record, and let the 3 second interval save once. */
  async function recordAndSaveOnce() {
    await renderWorkspace();
    await dictate();
    await startRecording();
    await tick(3_000);
  }
  /** Move time on and let the promises that were waiting settle. */
  async function tick(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    await flush();
  }
  const saveLabel = () => screen.getByTestId("save-status-label");

  it("shows 'Saved HH:MM' in the dock's status once a save has worked", async () => {
    await recordAndSaveOnce();
    expect(h.putLiveDraft).toHaveBeenCalled();
    expect(saveLabel().textContent).toMatch(/^Saved \d{2}:\d{2}$/);
    expect(saveLabel().getAttribute("data-tone")).toBe("ok");
    // One polite status for capture and save together, so neither is read twice.
    expect(screen.getByTestId("dock-status").getAttribute("aria-live")).toBe(
      "polite"
    );
  });

  it("stays quiet after a single failed save, and says 'Your transcript is not being saved' once saving has stopped", async () => {
    h.putLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    await recordAndSaveOnce();
    expect(banner()).toBeNull();
    expect(h.putLiveDraft).toHaveBeenCalledTimes(1);
    await tick(1_000);
    expect(h.putLiveDraft).toHaveBeenCalledTimes(2);
    expect(kindOnShow()).toBe("autosave-failing");
    expect(banner()?.getAttribute("role")).toBe("alert");
    expect(screen.getByText("Your transcript is not being saved")).toBeTruthy();
    expect(dismissButton()).toBeNull();
    expect(saveLabel().textContent).toBe("Not saved");
    expect(saveLabel().getAttribute("data-tone")).toBe("error");
  });

  it("retries after the failure without waiting for the next interval", async () => {
    h.putLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    await recordAndSaveOnce();
    expect(h.putLiveDraft).toHaveBeenCalledTimes(1);
    await tick(1_000);
    expect(h.putLiveDraft).toHaveBeenCalledTimes(2);
  });

  it("clears the warning by itself when saving works again", async () => {
    h.putLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    await recordAndSaveOnce();
    await tick(1_000);
    expect(kindOnShow()).toBe("autosave-failing");
    h.putLiveDraft.mockResolvedValue(undefined);
    await tick(2_000);
    expect(banner()).toBeNull();
    expect(saveLabel().textContent).toMatch(/^Saved /);
  });

  it("says 'You have been signed out — your transcript is not being saved' on a 401, and cannot be dismissed", async () => {
    h.putLiveDraft.mockRejectedValue(new LiveDraftError("auth", "no", 401));
    await recordAndSaveOnce();
    expect(kindOnShow()).toBe("auth-expired");
    expect(
      screen.getByText(
        "You have been signed out — your transcript is not being saved"
      )
    ).toBeTruthy();
    expect(screen.getByText(/sign in again/i)).toBeTruthy();
    expect(dismissButton()).toBeNull();
  });

  it("lets a capture failure outrank a save failure (selectMostSevereAlert)", async () => {
    h.putLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    await recordAndSaveOnce();
    await tick(1_000);
    expect(kindOnShow()).toBe("autosave-failing");
    await reportSpeech(FAILED);
    expect(kindOnShow()).toBe("speech-failed");
    // And the save failure is back when the capture one goes.
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    expect(kindOnShow()).toBe("autosave-failing");
  });

  it("warns 'This unsaved transcript will be deleted in 3 hours' for a draft 20.5 hours old (dismissible), and 'has expired' past 24 hours (not dismissible)", async () => {
    vi.useRealTimers();
    h.getLiveDraft.mockResolvedValue({
      transcript: TRANSCRIPT,
      form_data: {},
      saved_at: savedMinutesAgo(20.5 * 60),
    });
    const view = await renderWorkspace();
    await waitFor(() => expect(kindOnShow()).toBe("draft-expiring"));
    expect(
      screen.getByText("This unsaved transcript will be deleted in 3 hours")
    ).toBeTruthy();
    expect(banner()?.getAttribute("data-severity")).toBe("warning");
    expect(dismissButton()).not.toBeNull();
    view.unmount();

    h.getLiveDraft.mockReset().mockResolvedValue({
      transcript: TRANSCRIPT,
      form_data: {},
      saved_at: savedMinutesAgo(25 * 60),
    });
    await renderWorkspace();
    await waitFor(() => expect(kindOnShow()).toBe("draft-expiring"));
    expect(
      screen.getByText("This unsaved transcript has expired")
    ).toBeTruthy();
    expect(banner()?.getAttribute("role")).toBe("alert");
    expect(dismissButton()).toBeNull();
  });

  it("does not warn about expiry for a draft saved minutes ago", async () => {
    vi.useRealTimers();
    h.getLiveDraft.mockResolvedValue({
      transcript: TRANSCRIPT,
      form_data: {},
      saved_at: SAVED_RECENTLY,
    });
    await renderWorkspace();
    await screen.findByText(/Unsaved transcript found from/);
    expect(banner()).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("7. restoring a draft", () => {
  const OFFER = /Unsaved transcript found from/;
  const offered = (saved_at = SAVED_RECENTLY) =>
    h.getLiveDraft.mockResolvedValue({
      transcript: TRANSCRIPT,
      form_data: {},
      saved_at,
    });

  const offerRegion = () =>
    screen.getByRole("region", { name: "Unsaved dictation" });

  it("offers a draft under 24 hours old with Restore and Discard in a banner on the page, not a toast, and never lets the offer expire (D24, S-3.12)", async () => {
    offered();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderWorkspace();
    const text = await screen.findByText(OFFER);
    const region = offerRegion();
    expect(region.contains(text)).toBe(true);
    // The live words (what was found, and when), the words in it and how long it has left.
    expect(region.textContent).toContain("2 words");
    expect(region.textContent).toMatch(/It will be deleted in 23 hours/);
    expect(region.textContent).toMatch(
      /not saved until you restore it or discard it/
    );
    expect(
      within(region).getByRole("button", { name: "Restore" })
    ).toBeTruthy();
    expect(
      within(region).getByRole("button", { name: "Discard" })
    ).toBeTruthy();
    // Not in the toast host, and no toast: the message is on the page.
    expect(document.querySelector("#toasts [data-toast]")).toBeNull();
    expect(region.closest("#toasts")).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByText(OFFER)).toBeTruthy();
  });

  it("shows the offer on Details as well, so a judge who reloads on Details still sees it", async () => {
    offered();
    const view = await renderWorkspace("details");
    await screen.findByText(OFFER);
    expect(offerRegion()).toBeTruthy();
    view.rerender(<Workspace tab="notes" />);
    expect(
      screen.getAllByRole("region", { name: "Unsaved dictation" })
    ).toHaveLength(1);
  });

  it("has no Dismiss: the offer stays until it is restored or discarded", async () => {
    offered();
    await renderWorkspace();
    await screen.findByText(OFFER);
    await dictate();
    expect(
      within(offerRegion()).queryByRole("button", { name: /dismiss/i })
    ).toBeNull();
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "restore_pending",
    });
  });

  it("restores the words into the speech component and the draft stays on the server until it is saved over", async () => {
    offered();
    await renderWorkspace();
    await screen.findByText(OFFER);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });
    expect(h.speech.current.initialSectionedTranscript.background).toEqual(
      TRANSCRIPT.background
    );
    expect(screen.queryByText(OFFER)).toBeNull();
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
  });

  it("reports a failed lookup as an error, not as 'no draft'", async () => {
    h.getLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    await renderWorkspace();
    await waitFor(() => expect(kindOnShow()).toBe("draft-restore-failed"));
    expect(banner()?.getAttribute("role")).toBe("alert");
    expect(
      screen.getByText("We could not check for an unsaved transcript")
    ).toBeTruthy();
    expect(banner()?.textContent).toMatch(
      /does not mean there is nothing saved/
    );
  });

  it("tells the judge to sign in again when the lookup was refused on auth, and stays silent when there is no draft", async () => {
    h.getLiveDraft.mockRejectedValue(new LiveDraftError("auth", "no", 401));
    const view = await renderWorkspace();
    await waitFor(() => expect(kindOnShow()).toBe("draft-restore-failed"));
    expect(banner()?.textContent).toMatch(/Sign in again/);
    view.unmount();
    h.getLiveDraft.mockReset().mockResolvedValue(null);
    await renderWorkspace();
    expect(banner()).toBeNull();
    expect(screen.queryByText(OFFER)).toBeNull();
  });

  it("saves nothing over an offered draft until the offer is answered, then deletes the old one first", async () => {
    offered();
    await renderWorkspace();
    await screen.findByText(OFFER);
    await dictate({
      background: [{ speaker: "Judge", text: "new words", timestamp: "00:01" }],
      evidence: [],
      facts: [],
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 1_300)));
    expect(h.putLiveDraft).not.toHaveBeenCalled();
    // A jurisdiction switch is refused until it is answered.
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "restore_pending",
    });

    await act(async () => {
      fireEvent.click(
        within(offerRegion()).getByRole("button", { name: "Discard" })
      );
    });
    // Asked first: nothing is deleted, and still nothing is saved over the draft.
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
    expect(h.putLiveDraft).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "Discard",
        })
      );
    });
    expect(h.deleteLiveDraft).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(h.putLiveDraft).toHaveBeenCalled(), {
      timeout: 3_000,
    });
    expect(h.deleteLiveDraft.mock.invocationCallOrder[0]).toBeLessThan(
      h.putLiveDraft.mock.invocationCallOrder[0]
    );
  });

  it("Discard asks a named question before it deletes the server draft; Keep it leaves the draft and the offer", async () => {
    offered();
    await renderWorkspace();
    await screen.findByText(OFFER);
    await dictate();
    const discardButton = within(offerRegion()).getByRole("button", {
      name: "Discard",
    });
    await act(async () => {
      fireEvent.click(discardButton);
    });
    const dialog = screen.getByRole("alertdialog", {
      name: "Discard the unsaved dictation?",
    });
    expect(dialog.textContent).toContain(
      "It will be deleted now. You can't get it back."
    );
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
    // Still offered, and nothing may be saved over it.
    expect(offerRegion()).toBeTruthy();
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "restore_pending",
    });
  });

  it("Escape answers the Discard question as Keep it and focus goes back to Discard", async () => {
    offered();
    const user = userEvent.setup();
    await renderWorkspace();
    await screen.findByText(OFFER);
    const discardButton = within(offerRegion()).getByRole("button", {
      name: "Discard",
    });
    await user.click(discardButton);
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(document.activeElement).toBe(discardButton);
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
  });

  it("closes the offer once the server has deleted the draft, and says so when it could not", async () => {
    offered();
    h.deleteLiveDraft.mockRejectedValueOnce(new Error("network"));
    await renderWorkspace();
    await screen.findByText(OFFER);
    await dictate();
    await act(async () => {
      fireEvent.click(
        within(offerRegion()).getByRole("button", { name: "Discard" })
      );
    });
    const confirmDiscard = async () =>
      act(async () => {
        fireEvent.click(
          within(screen.getByRole("alertdialog")).getByRole("button", {
            name: "Discard",
          })
        );
      });
    await confirmDiscard();
    // Not deleted: the confirm stays open with the reason, and the offer is still there.
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "The unsaved dictation could not be deleted"
    );
    // (The page behind the dialog is hidden from the accessibility tree: look in the DOM.)
    expect(
      document.querySelector('[data-testid="restore-offer"]')
    ).toBeTruthy();
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "restore_pending",
    });
    await confirmDiscard();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      screen.queryByRole("region", { name: "Unsaved dictation" })
    ).toBeNull();
    expect(h.deleteLiveDraft).toHaveBeenCalledTimes(2);
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("starting a recording answers the offer, as live: it is no longer offered", async () => {
    offered();
    await renderWorkspace();
    await screen.findByText(OFFER);
    await startRecording();
    expect(
      screen.queryByRole("region", { name: "Unsaved dictation" })
    ).toBeNull();
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------
describe("8. leave guards", () => {
  const clickLink = (name: string) => {
    const link = screen.getByRole("link", { name });
    let reached = false;
    const end = (event: Event) => {
      reached = true;
      event.preventDefault();
    };
    window.addEventListener("click", end);
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    act(() => {
      link.dispatchEvent(event);
    });
    window.removeEventListener("click", end);
    return { stopped: !reached && event.defaultPrevented };
  };

  it("asks 'You're still recording' before a link leaves /hearing/current while recording: Keep recording changes nothing", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await renderWorkspace();
    await startRecording();
    expect(clickLink("Help").stopped).toBe(true);
    const dialog = screen.getByRole("alertdialog", {
      name: "You're still recording",
    });
    expect(
      within(dialog).getByRole("button", { name: "Pause and leave" })
    ).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Keep recording" })
      );
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(h.speech.current.recordingActive).toBe(true);
    expect(h.push).not.toHaveBeenCalled();
  });

  it("Pause and leave pauses first, lets the last words settle, then goes", async () => {
    vi.useFakeTimers();
    await renderWorkspace();
    await startRecording();
    clickLink("Hearings");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Pause and leave" }));
    });
    expect(h.speech.current.recordingActive).toBe(false);
    expect(h.push).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAUSE_SETTLE_MS);
    });
    expect(h.push).toHaveBeenCalledWith("/hearings");
  });

  it("does not ask, stop or recreate the session when moving between Notes and Details (SD-22)", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const view = await renderWorkspace();
    await startRecording();
    await reportSpeech(HEALTHY, { hasCapturedSpeech: true });
    h.setIsRecording.mockClear();
    expect(clickLink("Details tab").stopped).toBe(false);
    view.rerender(<Workspace tab="details" />);
    expect(clickLink("Notes tab").stopped).toBe(false);
    view.rerender(<Workspace tab="notes" />);

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
    expect(h.speechMounts.current).toBe(1);
    expect(h.speechUnmounts.current).toBe(0);
    expect(h.speech.current.recordingActive).toBe(true);
    // The app's recording flag, which the Back guard reads, was neither cleared nor set again.
    expect(h.setIsRecording).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Pause/ })).toBeTruthy();
  });

  it("tells the app it is recording, so the live guard on Back (providers/transcripts.tsx) applies; the dock adds none of its own", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await renderWorkspace();
    await startRecording();
    expect(h.setIsRecording).toHaveBeenLastCalledWith(true);
    window.dispatchEvent(new PopStateEvent("popstate"));
    // Not asked by the workspace's own guard: the provider asks (see dictation-back-guard.test.tsx).
    expect(confirm).not.toHaveBeenCalled();
    await pauseRecording();
    expect(h.setIsRecording).toHaveBeenLastCalledWith(false);
  });

  it("asks before a link leaves with an unanswered restore offer and work typed (LEAVE_BEFORE_RESTORE)", async () => {
    h.getLiveDraft.mockResolvedValue({
      transcript: TRANSCRIPT,
      form_data: {},
      saved_at: SAVED_RECENTLY,
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderWorkspace();
    await screen.findByText(/Unsaved transcript found from/);
    await dictate({
      background: [{ speaker: "Judge", text: "typed", timestamp: "00:01" }],
      evidence: [],
      facts: [],
    });
    expect(clickLink("Help").stopped).toBe(true);
    expect(confirm).toHaveBeenCalledWith(
      expect.stringMatching(/restore or discard the unsaved work/)
    );
  });

  it("saves the draft before a jurisdiction switch, and stops the switch if it cannot", async () => {
    await renderWorkspace();
    await dictate();
    await startRecording();
    await pauseRecording();
    h.putLiveDraft.mockClear();
    await act(() => prepareForJurisdictionSwitch());
    expect(h.putLiveDraft).toHaveBeenCalledTimes(1);
    expect(h.putLiveDraft.mock.calls[0][0]).toEqual(
      expect.objectContaining({ background: expect.any(Array) })
    );

    h.putLiveDraft.mockRejectedValue(new LiveDraftError("network", "boom"));
    await dictate({
      background: [{ speaker: "Judge", text: "more", timestamp: "00:09" }],
      evidence: [],
      facts: [],
    });
    await expect(prepareForJurisdictionSwitch()).rejects.toThrow("boom");
  });

  it("asks before a jurisdiction switch while recording, and Keep recording stops the switch", async () => {
    await renderWorkspace();
    await startRecording();
    const switching = prepareForJurisdictionSwitch().catch((error) => error);
    await screen.findByRole("alertdialog", { name: "You're still recording" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Keep recording" }));
    });
    expect(await switching).toMatchObject({ step: "dictating" });
    expect(h.speech.current.recordingActive).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
describe("9. dictation switched off while the page is open", () => {
  const OFF = "Dictation has been switched off.";
  const switchedOffBanner = () =>
    document.getElementById("dictation-switched-off");

  it("shows the banner on Notes and on Details, removes nothing, and ends nothing that is under way", async () => {
    const view = await renderWorkspace("notes");
    await dictate();
    expect(screen.queryByText(OFF)).toBeNull();
    h.dictationEnabled.current = false;
    view.rerender(<Workspace tab="notes" />);
    expect(switchedOffBanner()?.textContent).toContain(OFF);
    view.rerender(<Workspace tab="details" />);
    expect(switchedOffBanner()?.textContent).toContain(OFF);
    // Nothing removed: the same speech component, and the words are still there to copy.
    expect(h.speechUnmounts.current).toBe(0);
    expect(screen.getByText("the tab body")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
    });
    expect(h.clipboardText).toHaveBeenCalledWith(
      expect.stringContaining("Proceedings commenced")
    );
  });

  it("makes Record aria-disabled with the reason, and Copy text still works", async () => {
    h.dictationEnabled.current = false;
    await renderWorkspace("notes");
    await dictate();
    const record = screen.getByRole("button", { name: /^Record/ });
    expect(record.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(
      record.getAttribute("aria-describedby") as string
    );
    expect(reason?.textContent).toBe("Dictation has been switched off");
    // Using it starts nothing; it takes the judge to the banner.
    await act(async () => {
      fireEvent.click(record);
    });
    expect(h.speech.current.recordingActive).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
    });
    expect(h.clipboardText).toHaveBeenCalledWith(
      expect.stringContaining("Proceedings commenced")
    );
  });

  it("lets a recording that is already under way be paused", async () => {
    const view = await renderWorkspace("notes");
    await startRecording();
    h.dictationEnabled.current = false;
    view.rerender(<Workspace tab="notes" />);
    await pauseRecording();
    expect(h.speech.current.recordingActive).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
describe("10. Clear dictation after Copy text (no template, S-5.6)", () => {
  const copyIt = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
    });
  // The dock's, not the Copied toast's (which has one of the same name).
  const clearButton = () =>
    within(
      screen.getByRole("region", { name: "Dictation controls" })
    ).getByRole("button", { name: "Clear dictation" });

  it("asks 'Clear the dictation?' in a named dialog and clears only when confirmed", async () => {
    h.getLiveDraft.mockResolvedValue(null);
    await renderWorkspace("notes");
    await dictate();
    await copyIt();
    await act(async () => {
      fireEvent.click(clearButton());
    });
    const dialog = screen.getByRole("alertdialog", {
      name: "Clear the dictation?",
    });
    expect(dialog.textContent).toContain(
      "You've copied it. Clearing it empties every section so you can start the next one."
    );
    // Nothing is cleared by asking.
    expect(h.speechMounts.current).toBe(1);
    expect(
      within(dialog).getByRole("button", { name: "Keep it" })
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Clear dictation" })
      );
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // Cleared: the speech component was started afresh, and the button that opened the dialog
    // is gone (nothing is copied now).
    expect(h.speechMounts.current).toBe(2);
    expect(
      within(
        screen.getByRole("region", { name: "Dictation controls" })
      ).queryByRole("button", { name: "Clear dictation" })
    ).toBeNull();
  });

  it("Keep it, and Escape, leave the dictation alone and return focus to Clear dictation", async () => {
    const user = userEvent.setup();
    await renderWorkspace("notes");
    await dictate();
    await user.click(screen.getByRole("button", { name: "Copy text" }));
    const opener = clearButton();
    await user.click(opener);
    await screen.findByRole("alertdialog", { name: "Clear the dictation?" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // Focus comes back just after the dialog leaves the DOM.
    await waitFor(() => expect(document.activeElement).toBe(opener));
    await user.click(opener);
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(clearButton()).toBe(opener);
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("says 'Pause first, then clear' while recording and does not clear", async () => {
    await renderWorkspace("notes");
    await dictate();
    await copyIt();
    await startRecording();
    await act(async () => {
      fireEvent.click(clearButton());
    });
    const dialog = screen.getByRole("alertdialog", {
      name: "Clear the dictation?",
    });
    expect(dialog.textContent).toContain("Pause first, then clear.");
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Clear dictation" })
      );
    });
    // Refused: the dialog stays, and the dictation is still there.
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
    expect(h.speech.current.recordingActive).toBe(true);
  });

  it("is also what the Copied toast's Clear dictation opens, not an immediate clear", async () => {
    await renderWorkspace("notes");
    await dictate();
    await copyIt();
    const toastButton = within(
      document.querySelector("#toasts") as HTMLElement
    ).getByRole("button", { name: "Clear dictation" });
    await act(async () => {
      fireEvent.click(toastButton);
    });
    expect(
      screen.getByRole("alertdialog", { name: "Clear the dictation?" })
    ).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
// Item 11's third clause (the hearing_workspace flag flipping mid-recording, SD-23) needs the real
// shell and the router: it is dictation-safeguards-flag-flip.test.tsx.
describe("11. the dock and the banner on Details (reviewer additions)", () => {
  it("has the alert banner and the dock on Details while recording", async () => {
    await renderWorkspace("details", [JUDGMENT]);
    await startRecording();
    await reportSpeech(FAILED);
    expect(kindOnShow()).toBe("speech-failed");
    expect(
      screen.getByRole("region", { name: "Dictation controls" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Pause/ })).toBeTruthy();
    expect(document.title).toBe(NOT_RECORDING_TITLE);
  });
});

import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RecordPage from "@/app/record/page";
import { ToastHost } from "@/components/ui/toast-host";
import { HearingWorkspace } from "@/components/workspace/hearing-workspace";
import { NOT_RECORDING_TITLE } from "@/components/workspace/use-workspace-title";
import type { SpeechSessionState } from "@/hooks/use-realtime-transcription";
import { describeSpeechAlert } from "@/lib/speech-alerts";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-547, workspace-15, Part B item 11, third clause (SD-23, risk 22): the `hearing_workspace`
// flag flipping while a recording is open moves nothing. The runtime flags are read again every
// time the browser tab becomes visible, so an administrator switching the flag must not end a
// judge's live recording. The flag is changed here through the same hooks the shipped code reads
// (`useFlagsRead`, `useHearingWorkspace`), in both directions, on both pages:
//  - `/record` (`DictationWorkspace layout="legacy"`, the page the judge is on before cutover);
//  - `/hearing/current/*` (the real `HearingWorkspace` shell with the real workspace dictation).
// Each asserts: the one speech component is never unmounted or recreated, the recording goes on,
// nothing navigates (`replace` and `push` untouched), and the draft, the alarm and the title stay.
// The speech component is the stand-in the other pack files use; the real one on timers is
// dictation-safeguards-session.test.tsx.

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  segments: ["notes"] as string[],
  read: true,
  workspace: false,
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  setIsRecording: vi.fn(),
  speech: { current: null as any },
  speechMounts: { current: 0 },
  speechUnmounts: { current: 0 },
}));

waitForToastsToGo();

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: h.push }),
  useSearchParams: () => new URLSearchParams("mode=mic"),
  useSelectedLayoutSegments: () => h.segments,
  usePathname: () => "/hearing/current/notes",
}));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: null,
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (permission: string) =>
      ["recording.own", "dictation.use"].includes(permission),
    active: null,
  }),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useDictationEnabled: () => true,
  useFlagsRead: () => h.read,
  useHearingWorkspace: () => h.workspace,
  useHearingAssistant: () => false,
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
  useTranscripts: () => ({ setIsRecording: h.setIsRecording }),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
}));

Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
vi.stubGlobal(
  "ResizeObserver",
  class {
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
);

const FAILED: SpeechSessionState = {
  health: "failed",
  collapsesInWindow: 3,
  totalCollapses: 3,
  lastCancellation: null,
};
const TRANSCRIPT = {
  background: [
    { speaker: "Judge", text: "Proceedings commenced", timestamp: "00:00" },
  ],
  evidence: [],
  facts: [],
};

const page = (which: "record" | "workspace") =>
  which === "record" ? (
    <>
      <ToastHost />
      <RecordPage />
    </>
  ) : (
    <>
      <ToastHost />
      <HearingWorkspace hearingId="current" />
    </>
  );

async function open(which: "record" | "workspace") {
  const view = render(page(which));
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
  expect(h.getLiveDraft).toHaveBeenCalled();
  return view;
}

/** The flag changes, as a re-read of the runtime flags would change it, and the page re-renders. */
async function flipFlag(
  view: ReturnType<typeof render>,
  which: "record" | "workspace",
  to: boolean
) {
  h.workspace = to;
  await act(async () => view.rerender(page(which)));
  // Time for an effect, or a navigation that was going to be sent, to be sent.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
}

const record = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^(Record|Start)/ }));
  });

async function reportFailed() {
  await act(async () => {
    h.speech.current.onSpeechSessionChange({
      session: FAILED,
      alert: describeSpeechAlert({
        health: "failed",
        totalCollapses: 3,
        hasCapturedSpeech: false,
        noSpeechWarning: false,
        noSpeechThresholdSeconds: 90,
      }),
      isCapturing: false,
      dismissAlert: vi.fn(),
    });
  });
}

const banner = () => screen.queryByTestId("record-alert-banner");

beforeEach(() => {
  h.replace.mockReset();
  h.push.mockReset();
  h.setIsRecording.mockClear();
  h.segments = ["notes"];
  h.read = true;
  h.workspace = false;
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.speech.current = null;
  h.speechMounts.current = 0;
  h.speechUnmounts.current = 0;
  document.title = "Before";
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("11. the hearing_workspace flag flipping mid-recording moves nothing (SD-23)", () => {
  it.each([
    // `/record` is opened with the flag off (with it on, an idle page is sent to the workspace
    // once, which is workspace-23's rule); `/hearing/current` with it on (off, it sends the
    // visitor back to /record on the first read, SD-23 rule 2). Then the flag flips and flips back.
    ["/record", "record", "/record?mode=mic", false, true],
    [
      "/hearing/current/notes",
      "workspace",
      "/hearing/current/notes",
      true,
      false,
    ],
  ] as const)("%s: the recording, the draft and the alarm stay when the flag flips and flips back", async (_label, which, url, from, to) => {
    window.history.replaceState(null, "", url);
    h.workspace = from;
    const view = await open(which);

    await record();
    expect(h.speech.current.recordingActive).toBe(true);
    await act(async () => {
      h.speech.current.onTranscriptChange(TRANSCRIPT);
    });
    await reportFailed();
    expect(banner()?.getAttribute("data-kind")).toBe("speech-failed");
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    const mounts = h.speechMounts.current;

    await flipFlag(view, which, to);

    // Nothing moved the page, and the one speech component was neither stopped nor recreated.
    expect(h.replace).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
    expect(h.speech.current.recordingActive).toBe(true);
    expect(h.speechUnmounts.current).toBe(0);
    expect(h.speechMounts.current).toBe(mounts);
    // The alarm, its banner and the words are as they were.
    expect(banner()?.getAttribute("data-kind")).toBe("speech-failed");
    expect(document.title).toBe(NOT_RECORDING_TITLE);
    expect(h.deleteLiveDraft).not.toHaveBeenCalled();
    expect(screen.getByText("Transcript area")).toBeTruthy();
    expect(screen.queryByRole("status", { name: /loading/i })).toBeNull();

    // And back again, so a flip that is read twice moves nothing either.
    await flipFlag(view, which, from);
    expect(h.replace).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
    expect(h.speechUnmounts.current).toBe(0);
    expect(h.speech.current.recordingActive).toBe(true);
    expect(banner()?.getAttribute("data-kind")).toBe("speech-failed");
  });
});

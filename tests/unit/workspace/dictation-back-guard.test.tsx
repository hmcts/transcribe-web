import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { TranscriptsProvider } from "@/providers/transcripts";

// DIAAT-547, workspace-15, Part B item 8: Back while recording on /hearing/current still shows the
// live native confirm from providers/transcripts.tsx (the dock's own dialog cannot answer a
// popstate, workspace-14). The REAL TranscriptsProvider around the workspace's dictation: the
// workspace tells it when a recording starts and stops, and the provider does the asking.

const LEAVE_WARNING =
  "You have an active recording or processing in progress. Are you sure you want to leave? Your progress will be lost.";

vi.mock("@/providers/jurisdiction", async () => {
  const { mockJurisdictionModule } = await import("../../jurisdiction-helpers");
  return mockJurisdictionModule("ET");
});
vi.mock("@/providers/access", async () => {
  const helpers = await import("../../access-helpers");
  return helpers.mockAccessModule(() => helpers.ME.judge);
});
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useDictationEnabled: () => true,
}));
vi.mock("@/lib/database", () => ({
  getAllTranscriptionMetadata: vi.fn().mockResolvedValue([]),
  getTranscriptionById: vi.fn(),
  getTranscriptionJobs: vi.fn().mockResolvedValue([]),
  saveTranscription: vi.fn(),
  saveTranscriptionJob: vi.fn(),
  deleteTranscription: vi.fn(),
}));
vi.mock("@/lib/api-client", () => ({
  apiClient: { getAudioPlaybackUrl: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/hearing/current/notes",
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
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: () => <div>Notes editor</div>,
}));
vi.mock("@/components/audio/dictation", () => ({
  SpeechDemo: () => <div>Transcript area</div>,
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
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: vi.fn().mockResolvedValue(null),
  putLiveDraft: vi.fn().mockResolvedValue(undefined),
  deleteLiveDraft: vi.fn().mockResolvedValue(undefined),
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

function Page() {
  return (
    <TranscriptsProvider>
      <WorkspaceExtrasProvider>
        <DictationWorkspace layout="workspace" tab="notes" />
      </WorkspaceExtrasProvider>
    </TranscriptsProvider>
  );
}

const goBack = () => window.dispatchEvent(new PopStateEvent("popstate"));

beforeEach(() => {
  vi.spyOn(window.history, "pushState").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("Back while recording on /hearing/current", () => {
  it("asks with the live native confirm while recording, and on no keeps the page and the recording", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<Page />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Record/ })).toBeTruthy()
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
    });
    expect(screen.getByRole("button", { name: /^Pause/ })).toBeTruthy();

    goBack();
    expect(confirm).toHaveBeenCalledExactlyOnceWith(LEAVE_WARNING);
    // Not the dock's dialog: it cannot answer a popstate.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: /^Pause/ })).toBeTruthy();
  });

  it("does not ask when nothing is recording, and stops asking once paused", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<Page />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Record/ })).toBeTruthy()
    );
    goBack();
    expect(confirm).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Pause/ }));
    });
    goBack();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks the browser to confirm closing or reloading the tab while recording", async () => {
    render(<Page />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Record/ })).toBeTruthy()
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
    });
    const event = new Event("beforeunload", { cancelable: true });
    Object.defineProperty(event, "returnValue", {
      value: "unset",
      writable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

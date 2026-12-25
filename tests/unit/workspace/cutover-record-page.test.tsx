import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RecordPage from "@/app/record/page";
import { ToastHost } from "@/components/ui/toast-host";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-556, D18, SD-23 (workspace-23-cutover-links): `/record` opens `/hearing/current/notes` with
// `hearing_workspace` on, only once, only after the first flag read, and never while the old page
// holds work (a recording, typed words, a draft offered for restore). With the flag off it is the
// old page, unchanged: that is the rollback. This runs the real dictation page, as record-page does.

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  read: true,
  workspace: false,
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  speech: { current: null as any },
  editor: { current: null as any },
}));

waitForToastsToGo();

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: h.push }),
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
  useDictationEnabled: () => true,
  useFlagsRead: () => h.read,
  useHearingWorkspace: () => h.workspace,
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: (props: any) => {
    h.editor.current = props;
    return <div>Notes editor</div>;
  },
}));
vi.mock("@/components/audio/dictation", () => ({
  SpeechDemo: (props: any) => {
    h.speech.current = props;
    useEffect(() => undefined, []);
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
  useTranscripts: () => ({ setIsRecording: vi.fn() }),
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

const SAVED = {
  transcript: {
    background: [
      { speaker: "Judge", text: "Proceedings commenced", timestamp: "00:00" },
    ],
    evidence: [],
    facts: [],
  },
  form_data: {},
  saved_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
};

const startButton = () =>
  screen.queryByRole("button", { name: "Start recording" });

/** The page, drawn, with the draft lookup finished. */
async function drawPage() {
  const view = render(
    <>
      <ToastHost />
      <RecordPage />
    </>
  );
  await waitFor(() => expect(h.getLiveDraft).toHaveBeenCalled());
  await act(async () => undefined);
  return view;
}

const redraw = (view: ReturnType<typeof render>) =>
  act(async () =>
    view.rerender(
      <>
        <ToastHost />
        <RecordPage />
      </>
    )
  );

beforeEach(() => {
  h.replace.mockReset();
  h.push.mockReset();
  h.read = true;
  h.workspace = false;
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.speech.current = null;
  window.history.replaceState(null, "", "/record?mode=mic");
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("/record, hearing_workspace off", () => {
  it("is the old page, unchanged, and goes nowhere", async () => {
    await drawPage();
    expect(startButton()).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("a flag read that failed (flag off) is the old page too", async () => {
    h.read = true;
    h.workspace = false;
    await drawPage();
    expect(startButton()).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });
});

describe("/record, hearing_workspace on", () => {
  beforeEach(() => {
    h.workspace = true;
  });

  it("goes to the workspace's Notes once the draft has been looked for, and draws nothing of the old page", async () => {
    await drawPage();
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
    expect(h.replace).toHaveBeenCalledWith("/hearing/current/notes?mode=mic");
    expect(startButton()).toBeNull();
    expect(screen.getByText("Opening your dictation...")).toBeTruthy();
  });

  it("keeps the rest of the query", async () => {
    window.history.replaceState(null, "", "/record?mode=mic&x=1");
    await drawPage();
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
    expect(h.replace).toHaveBeenCalledWith(
      "/hearing/current/notes?mode=mic&x=1"
    );
  });

  it("goes with no mode at all", async () => {
    window.history.replaceState(null, "", "/record");
    await drawPage();
    await waitFor(() =>
      expect(h.replace).toHaveBeenCalledWith("/hearing/current/notes")
    );
  });

  it.each([
    "screen",
    "upload",
  ])("stays on the old page for mode=%s, the only page that knows it", async (mode) => {
    window.history.replaceState(null, "", `/record?mode=${mode}`);
    await drawPage();
    await act(async () => undefined);
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();
  });

  it("shows the old page and goes nowhere until the flags have been read, then goes once", async () => {
    h.read = false;
    const view = await drawPage();
    await act(async () => undefined);
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();

    h.read = true;
    await redraw(view);
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
    await redraw(view);
    expect(h.replace).toHaveBeenCalledTimes(1);
  });

  it("waits for the draft to be looked for, so an offer that is about to appear is not skipped", async () => {
    let answer: (draft: unknown) => void = () => undefined;
    h.getLiveDraft.mockReturnValue(
      new Promise((resolve) => (answer = resolve))
    );
    await drawPage();
    await act(async () => undefined);
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();

    await act(async () => answer(null));
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
  });

  it("goes when the lookup fails (not knowing of a draft is not holding work)", async () => {
    h.getLiveDraft.mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await drawPage();
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
  });

  it("does not go while a draft is offered for restore, and keeps the offer", async () => {
    h.getLiveDraft.mockResolvedValue(SAVED);
    await drawPage();
    await waitFor(() =>
      expect(screen.getByText(/Unsaved transcript found from/i)).toBeTruthy()
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();
  });

  it("does not go even when the offer is answered afterwards (once per load)", async () => {
    h.getLiveDraft.mockResolvedValue(SAVED);
    await drawPage();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /discard/i })).toBeTruthy()
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /discard/i }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();
  });

  it("does not go while a recording is under way, and a flag that comes on or is read later does not take it", async () => {
    h.read = false;
    const view = await drawPage();
    await act(async () => {
      fireEvent.click(startButton() as HTMLElement);
    });
    expect(h.speech.current.recordingActive).toBe(true);

    // The first read finds the flag on, with a recording running.
    h.read = true;
    await redraw(view);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(h.replace).not.toHaveBeenCalled();
    expect(h.speech.current.recordingActive).toBe(true);

    // Stopping it later does not send the page away either: it was decided for this load.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /pause|stop/i }));
    });
    await redraw(view);
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("does not go when words were typed or dictated before the first read", async () => {
    h.read = false;
    const view = await drawPage();
    await act(async () => {
      h.speech.current.onTranscriptChange({
        background: [{ speaker: "Judge", text: "Hello", timestamp: "00:00" }],
      });
    });
    h.read = true;
    await redraw(view);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();
  });
});

describe("a flag that changes while /record is open (SD-23)", () => {
  it("coming on moves nothing, and a recording goes on", async () => {
    const view = await drawPage();
    expect(startButton()).toBeTruthy();
    await act(async () => {
      fireEvent.click(startButton() as HTMLElement);
    });

    h.workspace = true;
    await redraw(view);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(h.replace).not.toHaveBeenCalled();
    expect(h.speech.current.recordingActive).toBe(true);
  });

  it("coming on moves an idle page nothing either", async () => {
    const view = await drawPage();
    h.workspace = true;
    await redraw(view);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();
  });

  it("going off after the redirect does not bring the old page back or send it again", async () => {
    h.workspace = true;
    const view = await drawPage();
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
    h.workspace = false;
    await redraw(view);
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(startButton()).toBeNull();
  });
});

describe("rollback and in-flight drafts (D18)", () => {
  it("rollback: with the flag off again, the next load of /record is the old page", async () => {
    h.workspace = true;
    const first = await drawPage();
    await waitFor(() => expect(h.replace).toHaveBeenCalledTimes(1));
    first.unmount();

    h.workspace = false;
    h.replace.mockReset();
    await drawPage();
    expect(startButton()).toBeTruthy();
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("a draft the old page saved is the draft the redirected page is offered: the same row, read the same way", async () => {
    // Started on /record: its work is saved to the one draft.
    const old = await drawPage();
    await act(async () => {
      h.speech.current.onTranscriptChange({
        background: [{ speaker: "Judge", text: "Hello", timestamp: "00:00" }],
      });
    });
    await waitFor(() => expect(h.putLiveDraft).toHaveBeenCalled(), {
      timeout: 4000,
    });
    const saved = h.putLiveDraft.mock.calls.at(-1);
    old.unmount();
    expect(h.getLiveDraft).toHaveBeenCalledTimes(1);

    // The same page, after the switch is on: the lookup it makes is the same call, with no
    // argument that names another draft, and it finds what was saved.
    h.workspace = true;
    h.getLiveDraft.mockClear();
    h.getLiveDraft.mockResolvedValue({
      transcript: saved?.[0],
      form_data: saved?.[1] ?? {},
      saved_at: new Date().toISOString(),
    });
    await drawPage();
    expect(h.getLiveDraft).toHaveBeenCalledWith();
    await waitFor(() =>
      expect(screen.getByText(/Unsaved transcript found from/i)).toBeTruthy()
    );
    // Offered, so it is the old page, with the offer, that is kept: nothing is lost.
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("the other direction: a draft started on /hearing/current is offered on /record after the rollback, and nothing redirects", async () => {
    // The workspace saves through the same hook, to the same row (tests/unit/workspace/
    // dictation-workspace.test.tsx, "discarding the draft", drives its putLiveDraft). With the
    // flag off again the old page looks that row up, with no argument, and offers it.
    h.workspace = false;
    h.getLiveDraft.mockResolvedValue({
      ...SAVED,
      transcript: {
        background: [
          {
            speaker: "Judge",
            text: "Started in the workspace",
            timestamp: "00:01",
          },
        ],
        evidence: [],
        facts: [],
      },
      saved_at: new Date().toISOString(),
    });
    window.history.replaceState(null, "", "/record?mode=mic");
    await drawPage();
    expect(h.getLiveDraft).toHaveBeenCalledWith();
    await waitFor(() =>
      expect(screen.getByText(/Unsaved transcript found from/i)).toBeTruthy()
    );
    expect(h.replace).not.toHaveBeenCalled();
    expect(startButton()).toBeTruthy();
  });
});

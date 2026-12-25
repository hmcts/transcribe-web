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
import { useDictationContext } from "@/components/workspace/dictation/dictation-context";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import {
  useWorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import { describeSpeechAlert } from "@/lib/speech-alerts";
import type { AvailableTemplate } from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-547, workspace-12: the dictation page's body mounted by the hearing workspace
// (`layout="workspace"`), above the tabs. It must give the shell what the header needs, show the
// alerts on every tab, and above all not end or restart a recording when the tab changes (SD-22).

const h = vi.hoisted(() => ({
  mockSetIsRecording: vi.fn(),
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  fetchTemplates: vi.fn(),
  speech: { current: null as any },
  speechMounts: { current: 0 },
  speechUnmounts: { current: 0 },
  dictationEnabled: { current: true },
  user: { current: null as any },
  push: vi.fn(),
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
    user: h.user.current,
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
  useTranscripts: () => ({ setIsRecording: h.mockSetIsRecording }),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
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
    {
      tag: "Party1Title",
      label: "First party is the",
      type: "dropdown",
      required: true,
      options: [
        { value: "Claimant", label: "Claimant" },
        { value: "Respondent", label: "Respondent" },
      ],
    },
    {
      tag: "Party2Rep",
      label: "Second party's representative",
      type: "text",
      required: false,
      options: [],
    },
  ],
};

const HEALTHY = {
  health: "healthy" as const,
  collapsesInWindow: 0,
  totalCollapses: 0,
  lastCancellation: null,
};

/** What the tab bodies read (inside the dictation) and what the shell reads (outside it). */
let seenContext: ReturnType<typeof useDictationContext> = null;
let seenExtras: ReturnType<typeof useWorkspaceExtras> = {};
function ContextProbe() {
  seenContext = useDictationContext();
  return null;
}
function ShellProbe() {
  seenExtras = useWorkspaceExtras();
  return null;
}

type Tab = "notes" | "details" | "decision";
function Workspace({
  tab,
  section,
  show = true,
}: {
  tab: Tab;
  section?: string;
  show?: boolean;
}) {
  return (
    <WorkspaceExtrasProvider>
      <ShellProbe />
      {show ? (
        <DictationWorkspace layout="workspace" tab={tab} section={section}>
          <ContextProbe />
          <p>the tab body</p>
        </DictationWorkspace>
      ) : null}
    </WorkspaceExtrasProvider>
  );
}

async function renderWorkspace(
  templates: AvailableTemplate[] = [JUDGMENT],
  tab: Tab = "notes"
) {
  h.fetchTemplates.mockResolvedValue(templates);
  const view = render(<Workspace tab={tab} />);
  await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
  return view;
}

async function reportSpeech(health: "healthy" | "failed") {
  const session =
    health === "healthy"
      ? HEALTHY
      : { ...HEALTHY, health: "failed" as const, totalCollapses: 3 };
  await act(async () => {
    h.speech.current.onSpeechSessionChange({
      session,
      alert: describeSpeechAlert({
        health,
        totalCollapses: session.totalCollapses,
        hasCapturedSpeech: false,
        noSpeechWarning: false,
        noSpeechThresholdSeconds: 90,
      }),
      isCapturing: health === "healthy",
      dismissAlert: vi.fn(),
    });
  });
}

async function dictate(text: string) {
  await act(async () => {
    h.speech.current.onTranscriptChange({
      background: [{ speaker: "Judge", text, timestamp: "00:00" }],
    });
  });
}

const startRecording = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
  });

beforeEach(() => {
  h.mockSetIsRecording.mockClear();
  h.push.mockClear();
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.fetchTemplates.mockReset();
  h.speech.current = null;
  h.speechMounts.current = 0;
  h.speechUnmounts.current = 0;
  h.dictationEnabled.current = true;
  h.user.current = null;
  document.documentElement.style.removeProperty("--record-alert-h");
  window.sessionStorage.clear();
  seenContext = null;
  seenExtras = {};
  document.title = "Before";
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('DictationWorkspace layout="legacy"', () => {
  it("is what /record renders: the footer's record control and Copy text, no workspace parts", async () => {
    h.fetchTemplates.mockResolvedValue([]);
    render(<RecordPage />);
    const start = screen.getByRole("button", { name: "Start recording" });
    expect(start.closest("footer")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
    expect(document.querySelector("[data-slot=workspace-notes]")).toBeNull();
    // The page's own title (DIAAT-553), set by the legacy layout only.
    expect(document.title).toMatch(/Record a decision/);
  });
});

describe('DictationWorkspace layout="workspace"', () => {
  it("draws the tab's children and the dictation: Notes shown, Details hidden", async () => {
    await renderWorkspace();
    expect(screen.getByText("the tab body")).toBeTruthy();
    expect(screen.getByText("Transcript area")).toBeTruthy();
    expect(
      document
        .querySelector("[data-slot=workspace-notes]")
        ?.hasAttribute("hidden")
    ).toBe(false);
    expect(
      document
        .querySelector("[data-slot=workspace-details]")
        ?.hasAttribute("hidden")
    ).toBe(true);
    // No page chrome of its own: no footer, and no title written by it.
    expect(document.querySelector("footer")).toBeNull();
    expect(document.title).toBe("Before");
  });

  it("passes the section in the address to the Notes part", async () => {
    h.fetchTemplates.mockResolvedValue([]);
    render(<Workspace tab="notes" section="section-2" />);
    await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
    expect(
      document
        .querySelector("[data-slot=workspace-notes]")
        ?.getAttribute("data-section")
    ).toBe("section-2");
  });

  it("shows the hearing form on Details and hides Notes there", async () => {
    await renderWorkspace([JUDGMENT], "details");
    expect(await screen.findByLabelText(/Case number/)).toBeTruthy();
    expect(
      document
        .querySelector("[data-slot=workspace-notes]")
        ?.hasAttribute("hidden")
    ).toBe(true);
    expect(
      document
        .querySelector("[data-slot=workspace-details]")
        ?.hasAttribute("hidden")
    ).toBe(false);
  });

  it("says there are no hearing details when there is no template", async () => {
    await renderWorkspace([], "details");
    expect(
      await screen.findByText(
        "There are no hearing details to fill in for this dictation."
      )
    ).toBeTruthy();
  });

  it("gives the shell the template, what is missing, and Submit hearing", async () => {
    await renderWorkspace();
    await waitFor(() => expect(seenContext?.templateName).toBe("Judgment"));
    expect(seenContext?.canSubmit).toBe(true);
    expect(seenContext?.missingCount).toBe(2);
    // The header's "Template:" link reads `templateName` (not `summaryExtra`).
    expect(seenExtras.templateName).toBe("Judgment");
    expect(seenExtras.summaryExtra).toBeUndefined();
    expect(seenExtras.detailsMissing).toBe(2);
    expect(seenExtras.detailsDone).toBe(false);
    expect(seenExtras.primaryAction).toMatchObject({
      label: "Submit hearing",
      busyLabel: "Submitting...",
      busy: false,
    });
    expect(seenExtras.alarm).toBe(false);
  });

  it("gives the shell no Submit and no Details count when there is no template", async () => {
    await renderWorkspace([]);
    await waitFor(() => expect(seenContext).not.toBeNull());
    expect(seenContext?.templateName).toBeNull();
    expect(seenContext?.canSubmit).toBe(false);
    expect(seenContext?.missingCount).toBe(0);
    expect(seenExtras.primaryAction).toBeUndefined();
    expect(seenExtras.templateName).toBeUndefined();
    expect(seenExtras.detailsMissing).toBeUndefined();
  });

  it("refuses to submit with required answers missing, sends nothing, and takes the judge to Details (no toast)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const error = vi.spyOn(toast, "error");
    await renderWorkspace();
    await waitFor(() => expect(seenExtras.primaryAction).toBeDefined());
    await act(async () => seenExtras.primaryAction?.onClick());
    // The legacy page toasts the first three; the workspace shows the error summary on Details
    // (workspace-16), and Submit is in the header, so the judge may be on Notes.
    expect(error).not.toHaveBeenCalled();
    expect(h.push).toHaveBeenCalledWith("/hearing/current/details");
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  });

  it("counts the words dictated, and knows that something was", async () => {
    await renderWorkspace([]);
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    expect(seenContext?.hasDictation).toBe(false);
    expect(seenContext?.wordCount).toBe(0);
    await dictate("Proceedings commenced at ten  o'clock");
    expect(seenContext?.hasDictation).toBe(true);
    expect(seenContext?.wordCount).toBe(5);
    expect(seenExtras.hasDictatedWords).toBe(true);
    expect(seenExtras.discardAction?.label).toBe("Discard dictation");
  });

  it("follows the recording in the context", async () => {
    await renderWorkspace([]);
    expect(seenContext?.isRecordingActive).toBe(false);
    await startRecording();
    expect(seenContext?.isRecordingActive).toBe(true);
    expect(h.speech.current.recordingActive).toBe(true);
    expect(h.mockSetIsRecording).toHaveBeenLastCalledWith(true);
  });

  describe("alerts", () => {
    it("shows the record alert on Details too, and sends the title alarm only through the extras", async () => {
      const view = await renderWorkspace([], "details");
      await startRecording();
      await reportSpeech("failed");
      expect(screen.getByRole("alert").textContent).toMatch(
        /not being recorded/
      );
      expect(seenExtras.alarm).toBe(true);
      // The shell's one title hook owns document.title (SD-22): this writes none.
      expect(document.title).toBe("Before");
      view.rerender(<Workspace tab="notes" />);
      expect(screen.getByRole("alert").textContent).toMatch(
        /not being recorded/
      );
      expect(seenExtras.alarm).toBe(true);
      await reportSpeech("healthy");
      expect(seenExtras.alarm).toBe(false);
    });

    it("shows that dictation was switched off on both tabs", async () => {
      h.dictationEnabled.current = false;
      const view = await renderWorkspace([], "notes");
      expect(screen.getByRole("alert").textContent).toContain(
        "Dictation has been switched off."
      );
      view.rerender(<Workspace tab="details" />);
      expect(screen.getByRole("alert").textContent).toContain(
        "Dictation has been switched off."
      );
    });
  });

  describe("Submit hearing", () => {
    it("is only the header's action: the tab bodies draw no Submit hearing button of their own (AC-X16)", async () => {
      const view = await renderWorkspace([JUDGMENT], "notes");
      await waitFor(() => expect(seenExtras.primaryAction).toBeDefined());
      for (const tab of ["notes", "details"] as const) {
        view.rerender(<Workspace tab={tab} />);
        expect(
          screen.queryAllByRole("button", { name: /Submit hearing/ })
        ).toHaveLength(0);
      }
    });
  });

  describe("the first-time name prompt", () => {
    const UNSET = { id: 7, email: "judge@example.test", preferred_name: null };

    it("asks how the judge's name should appear on the workspace, as /record does", async () => {
      h.user.current = UNSET;
      await renderWorkspace([], "notes");
      expect(
        await screen.findByRole("dialog", {
          name: "How should your name appear?",
        })
      ).toBeTruthy();
    });

    it("does not ask when the name is already set", async () => {
      h.user.current = { ...UNSET, preferred_name: "Judge Smith" };
      await renderWorkspace([], "notes");
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("never asks mid-recording", async () => {
      const view = await renderWorkspace([], "notes");
      await startRecording();
      h.user.current = UNSET;
      view.rerender(<Workspace tab="notes" />);
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  describe("the sticky alert banner", () => {
    it("sticks under the app header as the switched-off banner does, and publishes its height for what sticks beneath it", async () => {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
        function (this: Element) {
          const height = this.matches("[data-testid=record-alert-banner]")
            ? 88
            : 0;
          return { height } as DOMRect;
        }
      );
      await renderWorkspace([], "notes");
      const root = document.documentElement;
      expect(root.style.getPropertyValue("--record-alert-h")).toBe("");
      await startRecording();
      await reportSpeech("failed");
      const banner = screen.getByTestId("record-alert-banner");
      expect(banner.className).toContain("sticky");
      expect(banner.className).toContain("top-[var(--pinned-top)]");
      expect(banner.className).toContain("z-50");
      expect(root.style.getPropertyValue("--record-alert-h")).toBe("88px");
      await reportSpeech("healthy");
      expect(screen.queryByTestId("record-alert-banner")).toBeNull();
      expect(root.style.getPropertyValue("--record-alert-h")).toBe("");
    });

    it("keeps the Notes section list below it", async () => {
      const SECTIONED: AvailableTemplate = {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Reasons",
        service: null,
        fields: [],
        sections: [
          { tag: "Facts", label: "Facts" },
          { tag: "Reasons", label: "Reasons" },
        ],
      };
      await renderWorkspace([SECTIONED], "notes");
      const nav = await screen.findByRole("navigation", {
        name: "Sections to dictate",
      });
      expect(nav.parentElement?.className).toContain(
        "var(--record-alert-h,0px)"
      );
    });
  });

  describe("moving between tabs (SD-22)", () => {
    it("does not stop, restart or remount a recording, ask for the draft again, or ask to leave", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const view = await renderWorkspace();
      await waitFor(() => expect(h.getLiveDraft).toHaveBeenCalledTimes(1));
      await startRecording();
      await reportSpeech("healthy");
      await dictate("Proceedings commenced");
      expect(h.speechMounts.current).toBe(1);
      h.mockSetIsRecording.mockClear();
      const speechBefore = h.speech.current;

      view.rerender(<Workspace tab="details" />);
      view.rerender(<Workspace tab="decision" />);
      view.rerender(<Workspace tab="notes" />);

      // The same speech session, still recording, never torn down.
      expect(h.speechMounts.current).toBe(1);
      expect(h.speechUnmounts.current).toBe(0);
      expect(h.speech.current.recordingActive).toBe(true);
      expect(h.speech.current.initialSectionedTranscript).toBe(
        speechBefore.initialSectionedTranscript
      );
      expect(seenContext?.isRecordingActive).toBe(true);
      expect(screen.getByRole("button", { name: /^Pause/ })).toBeTruthy();
      // The app's recording flag was not cleared (it is, when the page unmounts).
      expect(h.mockSetIsRecording).not.toHaveBeenCalled();
      // The draft and the templates were not asked for again.
      expect(h.getLiveDraft).toHaveBeenCalledTimes(1);
      expect(h.fetchTemplates).toHaveBeenCalledTimes(1);
      // And no leave prompt, for a link or for Back.
      expect(confirm).not.toHaveBeenCalled();
      expect(screen.getByText("the tab body")).toBeTruthy();
    });

    it("keeps what was answered on Details when Notes is shown and Details again", async () => {
      const view = await renderWorkspace([JUDGMENT], "details");
      const reference = (await screen.findByLabelText(
        /Case number/
      )) as HTMLInputElement;
      fireEvent.change(reference, { target: { value: "1234/2026" } });
      view.rerender(<Workspace tab="notes" />);
      view.rerender(<Workspace tab="details" />);
      expect(
        (screen.getByLabelText(/Case number/) as HTMLInputElement).value
      ).toBe("1234/2026");
      expect(seenContext?.missingCount).toBe(1);
    });
  });

  describe("the Notes tab (workspace-13)", () => {
    const SECTIONED: AvailableTemplate = {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Reasons",
      service: null,
      fields: [],
      sections: [
        { tag: "Facts", label: "Facts" },
        { tag: "Reasons", label: "Reasons" },
      ],
    };
    const entry = (text: string) => ({
      speaker: "Judge",
      text,
      timestamp: "10:00",
    });

    it("lists the template's dictated boxes with the words in each, and Show: Dictation", async () => {
      await renderWorkspace([SECTIONED]);
      await screen.findByRole("navigation", { name: "Sections to dictate" });
      await act(async () => {
        h.speech.current.onTranscriptChange({
          "box:Facts": [entry("The claimant was dismissed")],
          "box:Reasons": [entry("It was unfair")],
        });
      });
      // The count settles once dictation has paused (it is not read out word by word).
      expect(
        await screen.findByRole(
          "button",
          { name: "Facts, 4 words" },
          { timeout: 3000 }
        )
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Reasons, 3 words" })
      ).toBeTruthy();
      expect(screen.getByRole("group", { name: "Show" })).toBeTruthy();
      expect(h.speech.current.visibleSection).toBe("box:Facts");
      expect(h.speech.current.showSectionNames).toBe(false);
    });

    it("opens the section named in the address once the template's sections have loaded", async () => {
      h.fetchTemplates.mockResolvedValue([SECTIONED]);
      render(<Workspace tab="notes" section="Reasons" />);
      await screen.findByRole("navigation", { name: "Sections to dictate" });
      await waitFor(() =>
        expect(h.speech.current.activeSection).toBe("box:Reasons")
      );
      expect(
        screen
          .getByRole("button", { name: /^Reasons/ })
          .getAttribute("aria-pressed")
      ).toBe("true");
      // Applied once: choosing another section is not undone.
      fireEvent.click(screen.getByRole("button", { name: /^Facts/ }));
      await waitFor(() =>
        expect(h.speech.current.activeSection).toBe("box:Facts")
      );
    });

    it("leaves the first section for a tag the template does not have", async () => {
      h.fetchTemplates.mockResolvedValue([SECTIONED]);
      render(<Workspace tab="notes" section="Nonsense" />);
      await screen.findByRole("navigation", { name: "Sections to dictate" });
      expect(h.speech.current.activeSection).toBe("box:Facts");
    });

    it("moves the dictation to the section chosen, while recording, with Alt+2", async () => {
      await renderWorkspace([SECTIONED]);
      await screen.findByRole("navigation", { name: "Sections to dictate" });
      await startRecording();
      fireEvent.keyDown(document.body, { altKey: true, code: "Digit2" });
      await waitFor(() =>
        expect(h.speech.current.activeSection).toBe("box:Reasons")
      );
      expect(h.speech.current.recordingActive).toBe(true);
      expect(h.speechMounts.current).toBe(1);
    });

    it("keeps dictation of another template's box, lists it as Not printed, and leaves it out of the submission", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          blob_path: "b",
          document_blob_path: "d",
          document_download_url: "u",
          transcription_id: "t",
          message: "ok",
        }),
      });
      vi.stubGlobal("fetch", fetchMock);
      await renderWorkspace([SECTIONED]);
      await screen.findByRole("navigation", { name: "Sections to dictate" });
      await act(async () => {
        h.speech.current.onTranscriptChange({
          "box:Facts": [entry("In the facts")],
          "box:OldFindings": [entry("From the old template")],
        });
      });
      expect(screen.getByText("Not printed")).toBeTruthy();
      expect(
        await screen.findByRole(
          "button",
          { name: "OldFindings, 4 words" },
          { timeout: 3000 }
        )
      ).toBeTruthy();
      // The speech component keeps it, so nothing is dropped from what it holds.
      expect(h.speech.current.sections.map((s: any) => s.key)).toEqual([
        "box:Facts",
        "box:Reasons",
        "box:OldFindings",
      ]);
      // Its words are not counted as printed.
      expect(seenContext?.wordCount).toBe(3);

      await waitFor(() => expect(seenExtras.primaryAction).toBeDefined());
      await act(async () => seenExtras.primaryAction?.onClick());
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
      expect(JSON.stringify(body)).not.toContain("From the old template");
      expect(body.sections.Facts.map((e: any) => e.text)).toEqual([
        "In the facts",
      ]);
      // Still held after the submission was made.
      expect(
        screen.getByRole("button", { name: "OldFindings, 4 words" })
      ).toBeTruthy();
      vi.unstubAllGlobals();
      vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    });

    it("prints it, as /record does, when there is no template", async () => {
      await renderWorkspace([]);
      await act(async () => {
        h.speech.current.onTranscriptChange({
          "box:OldFindings": [entry("From the old template")],
        });
      });
      expect(screen.queryByText("Not printed")).toBeNull();
      expect(seenContext?.wordCount).toBe(4);
    });
  });

  describe("discarding the draft", () => {
    it("clears the page and deletes the saved draft", async () => {
      await renderWorkspace([]);
      await waitFor(() => expect(h.speech.current).not.toBeNull());
      // A draft the page saved.
      await dictate("Proceedings commenced");
      // Saved shortly after the page's work last changed (DIAAT-414).
      await waitFor(() => expect(h.putLiveDraft).toHaveBeenCalled(), {
        timeout: 4000,
      });
      const keyBefore = h.speechMounts.current;
      await act(async () => {
        await seenContext?.discardDraft();
      });
      expect(h.deleteLiveDraft).toHaveBeenCalled();
      expect(h.speech.current.initialSectionedTranscript).toEqual({
        background: [],
        evidence: [],
        facts: [],
      });
      expect(h.speechMounts.current).toBe(keyBefore + 1);
      expect(seenContext?.hasDictation).toBe(false);
    });

    it("refuses while recording, and keeps everything", async () => {
      const info = vi.spyOn(toast, "info");
      await renderWorkspace([]);
      await startRecording();
      await dictate("Proceedings commenced");
      await act(async () => {
        await seenContext?.discardDraft();
      });
      expect(info).toHaveBeenCalledWith(
        "Pause recording before you discard the dictation."
      );
      expect(h.deleteLiveDraft).not.toHaveBeenCalled();
      expect(seenContext?.hasDictation).toBe(true);
    });
  });

  it("leaves nothing behind in the extras when it goes", async () => {
    const view = await renderWorkspace();
    await waitFor(() => expect(seenExtras.primaryAction).toBeDefined());
    view.rerender(<Workspace tab="notes" show={false} />);
    expect(seenExtras).toEqual({});
  });
});

import { act, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type DecisionInputsState,
  useDecisionInputs,
} from "@/components/workspace/dictation/dictation-context";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import type { AvailableTemplate } from "@/lib/templates-api";
import { waitForToastsToGo } from "../../toast-helpers";

// DIAAT-539, decision-11: the dictation workspace hands the Decision tab, read only, what a preview is
// made from and what a judge with no template can copy out (`useDecisionInputs`). The mocks are those
// of `tests/unit/workspace/dictation-workspace.test.tsx`: a template list, a stand-in for speech.

const h = vi.hoisted(() => ({
  fetchTemplates: vi.fn(),
  speech: { current: null as any },
}));

waitForToastsToGo();

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("mode=mic"),
}));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: { name: "Judge Rowan" },
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: () => <div>Notes editor</div>,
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
  useTranscripts: () => ({ setIsRecording: vi.fn() }),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: vi.fn().mockResolvedValue(null),
  putLiveDraft: vi.fn().mockResolvedValue(undefined),
  deleteLiveDraft: vi.fn().mockResolvedValue(undefined),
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

const JUDGMENT: AvailableTemplate = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Judgment",
  service: null,
  revision: "rev-9",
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

const TWO_SECTIONS: AvailableTemplate = {
  ...JUDGMENT,
  sections: [
    { tag: "Evidence", label: "Evidence" },
    { tag: "Reasons", label: "Reasons" },
  ],
};

let seen: DecisionInputsState | null = null;
function Probe() {
  seen = useDecisionInputs();
  return null;
}

async function mount(templates: AvailableTemplate[]) {
  h.fetchTemplates.mockResolvedValue(templates);
  render(
    <WorkspaceExtrasProvider>
      <DictationWorkspace layout="workspace" tab="decision">
        <Probe />
      </DictationWorkspace>
    </WorkspaceExtrasProvider>
  );
  await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
}

beforeEach(() => {
  h.fetchTemplates.mockReset();
  h.speech.current = null;
  seen = null;
  window.sessionStorage.clear();
});

describe("useDecisionInputs", () => {
  it("is loading until the templates have been read", async () => {
    let resolve!: (list: AvailableTemplate[]) => void;
    h.fetchTemplates.mockReturnValue(new Promise((r) => (resolve = r)));
    render(
      <WorkspaceExtrasProvider>
        <DictationWorkspace layout="workspace" tab="decision">
          <Probe />
        </DictationWorkspace>
      </WorkspaceExtrasProvider>
    );
    await waitFor(() => expect(h.fetchTemplates).toHaveBeenCalled());
    expect(seen?.phase).toBe("loading");
    expect(seen?.inputs).toBeNull();
    await act(async () => resolve([JUDGMENT]));
    await waitFor(() => expect(seen?.phase).toBe("ready"));
  });

  it("is ready with the inputs a submission would send: the template and its version, the answers, the dictation", async () => {
    await mount([JUDGMENT]);
    await waitFor(() => expect(seen?.phase).toBe("ready"));
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await act(async () => {
      h.speech.current.onTranscriptChange({
        background: [
          { speaker: "Judge", text: "  I accept it.  ", timestamp: "00:00" },
        ],
      });
    });
    expect(seen?.inputs).toEqual({
      template_id: JUDGMENT.id,
      template_revision: "rev-9",
      values: {},
      transcript: ["I accept it."],
      notes: "<p></p>",
    });
    // The copy source is the same words, by section, and the notes as written.
    expect(seen?.transcript.background?.[0].text).toBe("  I accept it.  ");
    expect(typeof seen?.notesHtml).toBe("string");
  });

  it("sends each dictated box's words to its own box when the template has several", async () => {
    await mount([TWO_SECTIONS]);
    await waitFor(() => expect(seen?.phase).toBe("ready"));
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await act(async () => {
      h.speech.current.onTranscriptChange({
        "box:Evidence": [
          { speaker: "J", text: "Evidence words", timestamp: "0" },
        ],
        "box:Reasons": [
          { speaker: "J", text: "Reasons words", timestamp: "1" },
        ],
      });
    });
    expect(seen?.inputs?.sections).toEqual({
      Evidence: ["Evidence words"],
      Reasons: ["Reasons words"],
    });
    expect(seen?.inputs?.transcript).toEqual([
      "Evidence words",
      "Reasons words",
    ]);
  });

  it("is no-template when the jurisdiction has no template, with the dictation still there to copy", async () => {
    await mount([]);
    await waitFor(() => expect(seen?.phase).toBe("no-template"));
    expect(seen?.inputs).toBeNull();
    await waitFor(() => expect(h.speech.current).not.toBeNull());
    await act(async () => {
      h.speech.current.onTranscriptChange({
        background: [{ speaker: "Judge", text: "Words", timestamp: "0" }],
      });
    });
    expect(seen?.transcript.background?.[0].text).toBe("Words");
  });

  it("is null outside a dictation workspace", () => {
    render(<Probe />);
    expect(seen).toBeNull();
  });
});

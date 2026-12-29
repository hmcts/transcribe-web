import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SectionedTranscript } from "@/components/audio/dictation/types";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import type { TranscriptionSegment } from "@/hooks/use-realtime-transcription";
import type { AvailableTemplate } from "@/lib/templates-api";

// DIAAT-547, workspace-15, Part B item 10 (DIAAT-417): a judge who switches section while
// dictating, by the section buttons or Alt+digit, has each part of an utterance filed under the
// section it was said in. The real speech component and the real workspace; only the Speech hook
// (the segments Speech delivers) and the transcript editor (to read what it was given) are doubled.
// The splitting logic itself is covered by tests/unit/dictation-section-switching.test.tsx and
// section-switches.test.ts on the legacy page; this proves the workspace wires it up.

// Stable objects: the page re-reads them every render, and a new `session` each time would loop.
const speech = vi.hoisted(() => ({
  segments: [] as TranscriptionSegment[],
  session: {
    health: "healthy" as const,
    collapsesInWindow: 0,
    totalCollapses: 0,
    lastCancellation: null,
  },
  connect: () => Promise.resolve(),
  disconnect: () => undefined,
}));
vi.mock("@/hooks/use-realtime-transcription", () => ({
  useRealtimeTranscription: () => ({
    status: "connected",
    segments: speech.segments,
    error: null,
    session: speech.session,
    connect: speech.connect,
    disconnect: speech.disconnect,
  }),
}));
const editor = vi.hoisted(() => ({ props: null as any }));
vi.mock("@/components/audio/dictation/transcript-editor", () => ({
  default: (props: any) => {
    editor.props = props;
    return <div data-testid="transcript-editor" />;
  },
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: () => <div>Notes editor</div>,
}));
vi.mock("@/lib/environment", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/environment")>()),
  shouldPrepopulateLocalDemoData: () => false,
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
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
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: vi.fn(),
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

const SECTIONED: AvailableTemplate = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Reasons",
  service: null,
  fields: [],
  sections: [
    { tag: "Facts", label: "Facts" },
    { tag: "Reasons", label: "Reasons" },
    { tag: "Decision", label: "Decision" },
  ],
};

/** A word every 400 ms from `at`. */
const words = (text: string, at: number) =>
  text.split(" ").map((word, i) => ({
    word,
    startMs: at + i * 400,
    endMs: at + i * 400 + 350,
  }));
const endOf = (said: { endMs: number }[]) => said[said.length - 1].endMs;
const texts = (transcript: SectionedTranscript, section: string) =>
  (transcript[section] ?? []).map((entry) => entry.text);

function Workspace() {
  return (
    <WorkspaceExtrasProvider>
      <DictationWorkspace layout="workspace" tab="notes" />
    </WorkspaceExtrasProvider>
  );
}

async function renderRecording() {
  const { fetchAvailableTemplates } = await import("@/lib/templates-api");
  vi.mocked(fetchAvailableTemplates).mockResolvedValue([SECTIONED]);
  const view = render(<Workspace />);
  await screen.findByRole("navigation", { name: "Sections to dictate" });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Record/ }));
  });
  await waitFor(() => expect(editor.props.activeSection).toBe("box:Facts"));
  return view;
}

/** What Speech delivers, at a time on the fake clock; the page draws it. */
function hear(
  view: ReturnType<typeof render>,
  segments: TranscriptionSegment[],
  at: number
) {
  vi.spyOn(Date, "now").mockReturnValue(at);
  speech.segments = segments;
  act(() => view.rerender(<Workspace />));
}

beforeEach(() => {
  speech.segments = [];
  editor.props = null;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("10. section switching while recording splits an utterance at the switch (DIAAT-417)", () => {
  it("files what was said before an Alt+digit switch under the first section and the rest under the second", async () => {
    const view = await renderRecording();
    const said = words("the claimant was dismissed i find it unfair", 1000);

    // Reasons chosen as "i" begins, with Alt+2 (Facts is 1, Reasons is 2).
    vi.spyOn(Date, "now").mockReturnValue(said[4].startMs);
    await act(async () => {
      fireEvent.keyDown(document.body, { altKey: true, code: "Digit2" });
    });
    await waitFor(() => expect(editor.props.activeSection).toBe("box:Reasons"));

    // Speech finishes the utterance as one, after the switch.
    hear(
      view,
      [
        {
          id: "seg-1",
          speaker: "Guest-1",
          text: "The claimant was dismissed. I find it unfair.",
          isFinal: true,
          timing: { startMs: 1000, endMs: endOf(said), words: said },
        },
      ],
      7000
    );

    const transcript = editor.props.sectionedTranscript as SectionedTranscript;
    expect(texts(transcript, "box:Facts")).toEqual([
      "The claimant was dismissed.",
    ]);
    expect(texts(transcript, "box:Reasons")).toEqual(["I find it unfair."]);
    expect(texts(transcript, "box:Decision")).toEqual([]);
  });

  it("does the same for a switch made with the section button", async () => {
    const view = await renderRecording();
    const said = words("the claimant was dismissed i find it unfair", 1000);

    vi.spyOn(Date, "now").mockReturnValue(said[4].startMs);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Reasons/ }));
    });
    await waitFor(() => expect(editor.props.activeSection).toBe("box:Reasons"));
    hear(
      view,
      [
        {
          id: "seg-1",
          speaker: "Guest-1",
          text: "The claimant was dismissed. I find it unfair.",
          isFinal: true,
          timing: { startMs: 1000, endMs: endOf(said), words: said },
        },
      ],
      7000
    );

    const transcript = editor.props.sectionedTranscript as SectionedTranscript;
    expect(texts(transcript, "box:Facts")).toEqual([
      "The claimant was dismissed.",
    ]);
    expect(texts(transcript, "box:Reasons")).toEqual(["I find it unfair."]);
  });

  it("goes on filing the next utterance whole under the section then chosen, and repeats nothing", async () => {
    const view = await renderRecording();
    const first = words("the claimant was dismissed i find it unfair", 1000);
    vi.spyOn(Date, "now").mockReturnValue(first[4].startMs);
    await act(async () => {
      fireEvent.keyDown(document.body, { altKey: true, code: "Digit2" });
    });
    await waitFor(() => expect(editor.props.activeSection).toBe("box:Reasons"));
    vi.spyOn(Date, "now").mockReturnValue(8000);
    await act(async () => {
      fireEvent.keyDown(document.body, { altKey: true, code: "Digit3" });
    });
    await waitFor(() =>
      expect(editor.props.activeSection).toBe("box:Decision")
    );
    const next = words("the claim succeeds", 8100);
    hear(
      view,
      [
        {
          id: "seg-1",
          speaker: "Guest-1",
          text: "The claimant was dismissed. I find it unfair.",
          isFinal: true,
          timing: { startMs: 1000, endMs: endOf(first), words: first },
        },
        {
          id: "seg-2",
          speaker: "Guest-1",
          text: "The claim succeeds.",
          isFinal: true,
          timing: { startMs: 8100, endMs: endOf(next), words: next },
        },
      ],
      10_000
    );

    const transcript = editor.props.sectionedTranscript as SectionedTranscript;
    expect(texts(transcript, "box:Facts")).toEqual([
      "The claimant was dismissed.",
    ]);
    expect(texts(transcript, "box:Reasons")).toEqual(["I find it unfair."]);
    expect(texts(transcript, "box:Decision")).toEqual(["The claim succeeds."]);
  });
});

import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LiveDictation from "@/components/audio/dictation/dictation";
import type { SectionedTranscript } from "@/components/audio/dictation/types";

// DIAAT-547, workspace-13: the Notes tab gives the speech component the sections not printed as
// sections of their own, so what is kept under them stays where it is, and is passed on in what
// the page saves, whichever section is edited.

vi.mock("@/hooks/use-realtime-transcription", () => ({
  useRealtimeTranscription: () => ({
    segments: [],
    error: null,
    session: { health: "idle", totalCollapses: 0 },
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  }),
}));
const editor = vi.hoisted(() => ({ props: null as any }));
vi.mock("@/components/audio/dictation/transcript-editor", () => ({
  default: (props: any) => {
    editor.props = props;
    return <div />;
  },
}));
vi.mock("@/lib/environment", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/environment")>()),
  shouldPrepopulateLocalDemoData: () => false,
}));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({ user: null, loading: false }),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("ET")
);
vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
  default: () => true,
}));

const said = (text: string) => ({ speaker: "Judge", text, timestamp: "10:00" });
const SECTIONS = [
  { key: "box:Facts", label: "Facts", color: "bg-blue-500" },
  { key: "box:Reasons", label: "Reasons", color: "bg-amber-500" },
  { key: "box:Old", label: "Old", color: "bg-neutral-400" },
];
const KEPT: SectionedTranscript = {
  "box:Facts": [said("A fact.")],
  "box:Reasons": [said("A reason.")],
  "box:Old": [said("From the old template.")],
};

function renderDictation() {
  const onTranscriptChange = vi.fn();
  render(
    <LiveDictation
      embedded
      sections={SECTIONS}
      activeSection="box:Facts"
      visibleSection="box:Old"
      initialSectionedTranscript={KEPT}
      onTranscriptChange={onTranscriptChange}
    />
  );
  return onTranscriptChange;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("a section that is not printed, in the speech component", () => {
  it("hands the section on show to the editor, and shows the text under its own section", () => {
    renderDictation();
    expect(editor.props.visibleSection).toBe("box:Old");
    expect(editor.props.sectionedTranscript["box:Old"]).toEqual([
      said("From the old template."),
    ]);
    // Not moved into the first section.
    expect(editor.props.sectionedTranscript["box:Facts"]).toEqual([
      said("A fact."),
    ]);
  });

  it("keeps it when the first section is edited, which would take in anything not a section", () => {
    const onTranscriptChange = renderDictation();
    const shown = editor.props.sectionedTranscript;
    act(() => {
      editor.props.onTranscriptUpdate({
        ...shown,
        "box:Facts": [said("A fact, corrected.")],
      });
    });
    expect(onTranscriptChange).toHaveBeenLastCalledWith({
      "box:Facts": [said("A fact, corrected.")],
      "box:Reasons": [said("A reason.")],
      "box:Old": [said("From the old template.")],
    });
  });

  it("saves an edit or a deletion made in it, and nothing else changes", () => {
    const onTranscriptChange = renderDictation();
    const shown = editor.props.sectionedTranscript;
    act(() => {
      editor.props.onTranscriptUpdate({ ...shown, "box:Old": [] });
    });
    expect(onTranscriptChange).toHaveBeenLastCalledWith({
      "box:Facts": [said("A fact.")],
      "box:Reasons": [said("A reason.")],
      "box:Old": [],
    });
  });
});

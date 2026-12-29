import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TranscriptEditor from "@/components/audio/dictation/transcript-editor";
import type {
  DictationSection,
  SectionedTranscript,
} from "@/components/audio/dictation/types";

// DIAAT-547, workspace-13: the Notes tab shows one section's text at a time. The editor keeps
// every section; only what it draws changes, and the interim words (grey) are hidden from a
// screen reader until they are confirmed.

const SECTIONS: DictationSection[] = [
  { key: "box:Facts", label: "Facts", color: "bg-blue-500" },
  { key: "box:Reasons", label: "Reasons", color: "bg-amber-500" },
  { key: "box:Old", label: "Old", color: "bg-neutral-400" },
];
const said = (text: string) => ({ speaker: "Judge", text, timestamp: "10:00" });
const TRANSCRIPT: SectionedTranscript = {
  "box:Facts": [said("A fact.")],
  "box:Reasons": [said("A reason.")],
  "box:Old": [said("Kept, not printed.")],
};

function draw(over: Partial<Parameters<typeof TranscriptEditor>[0]> = {}) {
  return (
    <TranscriptEditor
      sectionedTranscript={TRANSCRIPT}
      sections={SECTIONS}
      activeSection="box:Facts"
      interimTargetSection={null}
      interimText=""
      isListening={false}
      onTranscriptUpdate={vi.fn()}
      showSectionNames={false}
      {...over}
    />
  );
}

// jsdom has no scrollTo; the editor scrolls to the newest line.
Element.prototype.scrollTo ??= vi.fn();

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TranscriptEditor with one section shown", () => {
  it("draws all sections when no section is chosen, as before", () => {
    render(draw());
    expect(screen.getByText("A fact.")).toBeTruthy();
    expect(screen.getByText("A reason.")).toBeTruthy();
    expect(screen.getByText("Kept, not printed.")).toBeTruthy();
  });

  it("draws only the section chosen", () => {
    const view = render(draw({ visibleSection: "box:Reasons" }));
    expect(screen.queryByText("A fact.")).toBeNull();
    expect(screen.getByText("A reason.")).toBeTruthy();
    expect(screen.queryByText("Kept, not printed.")).toBeNull();
    view.rerender(draw({ visibleSection: "box:Old" }));
    expect(screen.getByText("Kept, not printed.")).toBeTruthy();
    expect(screen.queryByText("A reason.")).toBeNull();
  });

  it("says there is nothing yet for a section with no text", () => {
    render(draw({ sectionedTranscript: {}, visibleSection: "box:Facts" }));
    expect(screen.getByText(/to begin/)).toBeTruthy();
  });

  it("hides the interim words from assistive technology, and shows them only in their section", () => {
    const interim = {
      interimText: "Judge: still being sa",
      interimTargetSection: "box:Facts",
      isListening: true,
    };
    const view = render(draw({ ...interim, visibleSection: "box:Facts" }));
    const words = screen.getByText("still being sa");
    expect(words.closest("[aria-hidden=true]")).not.toBeNull();
    view.rerender(draw({ ...interim, visibleSection: "box:Reasons" }));
    expect(screen.queryByText("still being sa")).toBeNull();
  });

  it("leaves the interim words readable when it draws all sections, as before", () => {
    render(
      draw({
        interimText: "Judge: still being sa",
        interimTargetSection: "box:Facts",
        isListening: true,
      })
    );
    const words = screen.getByText("still being sa");
    expect(words.closest("[aria-hidden=true]")).toBeNull();
  });

  it("shows what was said before a switch only in the section it was said in", () => {
    const earlier = {
      interimText: "Judge: and now the reasons",
      interimTargetSection: "box:Reasons",
      interimEarlier: [{ section: "box:Facts", text: "the last of the facts" }],
      isListening: true,
    };
    const view = render(draw({ ...earlier, visibleSection: "box:Facts" }));
    expect(screen.getByText("the last of the facts")).toBeTruthy();
    expect(screen.queryByText("and now the reasons")).toBeNull();
    view.rerender(draw({ ...earlier, visibleSection: "box:Reasons" }));
    expect(screen.queryByText("the last of the facts")).toBeNull();
    expect(screen.getByText("and now the reasons")).toBeTruthy();
  });
});

// Edits go to the whole transcript, whichever section is on show.
describe("editing with one section shown", () => {
  it("deletes only the line of the section on show, and keeps the others", () => {
    const onTranscriptUpdate = vi.fn();
    render(draw({ visibleSection: "box:Old", onTranscriptUpdate }));
    const remove = screen.getByRole("button", { name: "Delete message" });
    fireEvent.click(remove);
    fireEvent.click(
      screen.getByRole("button", { name: "Click again to delete" })
    );
    expect(onTranscriptUpdate).toHaveBeenCalledWith({
      ...TRANSCRIPT,
      "box:Old": [],
    });
  });
});

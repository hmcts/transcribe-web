import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type DictationSection,
  SECTION_COLORS,
} from "@/components/audio/dictation/types";
import { NotesTab } from "@/components/workspace/dictation/notes-tab";
import {
  SectionNav,
  WORD_COUNT_DEBOUNCE_MS,
} from "@/components/workspace/dictation/section-nav";
import type { Dictation } from "@/components/workspace/dictation/use-dictation";

// DIAAT-547, workspace-13: the Notes tab's section list, Alt+1 to Alt+9, the Dictation / My notes
// control, the section deep link and the "Not printed" sections.

const h = vi.hoisted(() => ({
  speech: { current: null as any },
  announce: vi.fn(),
}));

vi.mock("@/components/audio/dictation", () => ({
  SpeechDemo: (props: any) => {
    h.speech.current = props;
    return <div>Transcript area</div>;
  },
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: (props: any) => <div aria-label={props.editorAriaLabel}>editor</div>,
}));
vi.mock("@/lib/announce", () => ({ announce: h.announce }));

const SECTIONS: DictationSection[] = [
  { key: "box:Summary", label: "Summary", color: SECTION_COLORS[0] },
  { key: "box:Evidence", label: "Evidence", color: SECTION_COLORS[1] },
  { key: "box:Reasons", label: "Reasons", color: SECTION_COLORS[2] },
];

const OLD: DictationSection = {
  key: "box:OldFindings",
  label: "OldFindings",
  color: "bg-neutral-400",
};

interface Props {
  sections?: DictationSection[];
  notPrinted?: DictationSection[];
  counts?: Record<string, number>;
  templateName?: string | null;
  capturing?: boolean;
  recording?: boolean;
  section?: string;
  visible?: boolean;
}

const setActive = vi.fn();

function Tab({
  sections = SECTIONS,
  notPrinted = [],
  counts = {},
  templateName = "Judgment",
  capturing = false,
  recording = false,
  section,
  visible = true,
}: Props) {
  const [activeSection, setActiveSectionState] = useState(sections[0].key);
  const dictation = {
    dictationSections: sections,
    hasSectionChoice: sections.length > 1,
    notPrinted,
    sectionWordCounts: counts,
    activeSection,
    setActiveSection: (key: string) => {
      setActive(key);
      setActiveSectionState(key);
    },
    isCapturingSpeechNow: capturing,
    isRecordingActive: recording,
    templateName,
    recordingModeDescription: "",
    speechDemoKey: 0,
    restoredTranscript: undefined,
    setSectionedTranscript: vi.fn(),
    setSpeechReport: vi.fn(),
    notesEditorKey: 0,
    editorContent: "",
    setEditorContent: vi.fn(),
    handleCitationClick: vi.fn(),
  } as unknown as Dictation;
  return (
    <>
      <button type="button">Record control</button>
      <div id="ask-panel">
        <input aria-label="Ask" />
      </div>
      <NotesTab dictation={dictation} section={section} visible={visible} />
    </>
  );
}

const pressed = (name: RegExp | string) =>
  screen.getByRole("button", { name }).getAttribute("aria-pressed");

beforeEach(() => {
  h.speech.current = null;
  h.announce.mockClear();
  setActive.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("SectionNav", () => {
  it("marks the chosen section, in both lists, with a border as well as a tint (1.4.11)", () => {
    render(nav({ notPrinted: [{ ...OLD, words: 7 }] }));
    for (const button of within(
      screen.getByRole("navigation", { name: "Sections to dictate" })
    ).getAllByRole("button")) {
      expect(button.className).toContain("border-2 border-transparent");
      expect(button.className).toContain(
        "aria-pressed:border-[color:var(--bn-accent-text,currentColor)]"
      );
    }
  });

  const items = SECTIONS.map((s, i) => ({ ...s, words: (i + 1) * 10 }));
  const nav = (over: Partial<Parameters<typeof SectionNav>[0]> = {}) => (
    <SectionNav
      sections={items}
      activeKey="box:Evidence"
      isRecording={false}
      onSelect={vi.fn()}
      notPrinted={[]}
      viewedNotPrintedKey={null}
      onSelectNotPrinted={vi.fn()}
      templateName="Judgment"
      {...over}
    />
  );

  it("is a navigation named Sections to dictate, with a button per section in order", () => {
    render(nav());
    const list = screen.getByRole("navigation", {
      name: "Sections to dictate",
    });
    const buttons = within(list).getAllByRole("button");
    expect(buttons.length).toBe(3);
    // Each name is the section and its count, in the template's order.
    for (const name of [
      "Summary, 10 words",
      "Evidence, 20 words",
      "Reasons, 30 words",
    ]) {
      expect(within(list).getByRole("button", { name })).toBeTruthy();
    }
    expect(buttons.map((b) => b.textContent?.slice(0, 3))).toEqual([
      "Sum",
      "Evi",
      "Rea",
    ]);
    expect(screen.getByText("Sections")).toBeTruthy();
  });

  it("marks the section dictated into, and gives each button its Alt+number", () => {
    render(nav());
    expect(pressed(/^Summary/)).toBe("false");
    expect(pressed(/^Evidence/)).toBe("true");
    expect(
      screen
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-keyshortcuts"))
    ).toEqual(["Alt+1", "Alt+2", "Alt+3"]);
  });

  it("uses the shared section colours, hidden from assistive technology", () => {
    render(nav());
    const swatches = screen
      .getAllByRole("button")
      .map((b) => b.querySelector("[aria-hidden=true]"));
    expect(swatches.map((s) => s?.className)).toEqual([
      expect.stringContaining(SECTION_COLORS[0]),
      expect.stringContaining(SECTION_COLORS[1]),
      expect.stringContaining(SECTION_COLORS[2]),
    ]);
  });

  it("says one word, not one words", () => {
    render(nav({ sections: [{ ...items[0], words: 1 }, items[1]] }));
    expect(
      screen.getByRole("button", { name: "Summary, 1 word" })
    ).toBeTruthy();
  });

  it("shows a new word count only once dictation has paused, not for each word", () => {
    vi.useFakeTimers();
    const view = render(nav());
    expect(
      screen.getByRole("button", { name: "Summary, 10 words" })
    ).toBeTruthy();
    for (const words of [11, 12, 13]) {
      view.rerender(
        nav({ sections: [{ ...items[0], words }, ...items.slice(1)] })
      );
      act(() => {
        vi.advanceTimersByTime(WORD_COUNT_DEBOUNCE_MS - 100);
      });
    }
    // Still the old count: each new word restarted the wait.
    expect(
      screen.getByRole("button", { name: "Summary, 10 words" })
    ).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(
      screen.getByRole("button", { name: "Summary, 13 words" })
    ).toBeTruthy();
  });

  it("names the template, or says there is none", () => {
    const view = render(nav());
    expect(
      screen.getByText(/These sections are the dictated boxes in the/)
        .textContent
    ).toBe("These sections are the dictated boxes in the Judgment template.");
    view.rerender(nav({ templateName: null }));
    expect(
      screen.getByText(
        "No template: dictate here and copy the text into your own document."
      )
    ).toBeTruthy();
  });

  it("lists dictation kept under another template's box under Not printed", () => {
    const onSelectNotPrinted = vi.fn();
    render(
      nav({
        notPrinted: [{ ...OLD, words: 7 }],
        onSelectNotPrinted,
      })
    );
    expect(screen.getByText("Not printed")).toBeTruthy();
    const old = screen.getByRole("button", { name: "OldFindings, 7 words" });
    expect(old.getAttribute("aria-pressed")).toBe("false");
    expect(old.getAttribute("aria-keyshortcuts")).toBeNull();
    fireEvent.click(old);
    expect(onSelectNotPrinted).toHaveBeenCalledWith("box:OldFindings");
    expect(
      screen.getByText(/not in the Judgment template, so they are kept here/)
    ).toBeTruthy();
  });
});

describe("NotesTab", () => {
  it("lists a section for each dictated box, with its words", () => {
    render(
      <Tab
        counts={{ "box:Summary": 4, "box:Evidence": 0, "box:Reasons": 12 }}
      />
    );
    expect(
      screen.getByRole("button", { name: "Summary, 4 words" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Evidence, 0 words" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Reasons, 12 words" })
    ).toBeTruthy();
  });

  it("shows no section list for a template with one dictated box", () => {
    render(
      <Tab
        sections={[{ key: "background", label: "Background", color: "x" }]}
      />
    );
    expect(
      screen.queryByRole("navigation", { name: "Sections to dictate" })
    ).toBeNull();
    expect(
      screen.getByRole("heading", { level: 2, name: "Dictation" })
    ).toBeTruthy();
  });

  it("shows Dictation first, and Dictation and My notes as a Show group", () => {
    render(<Tab />);
    const group = screen.getByRole("group", { name: "Show" });
    expect(group.querySelectorAll("button").length).toBe(2);
    expect(pressed("Dictation")).toBe("true");
    expect(pressed("My notes")).toBe("false");
    expect(
      screen.getByText("Printed in the decision, in the matching section.")
    ).toBeTruthy();
  });

  // jsdom has no cascade: these hold the classes. The chosen view is a tint and a shadow, 1.05:1
  // and 1.2:1 against what is beside it (1.4.11), so each also has a 2 px border at 3:1 or more,
  // and every segment has a transparent one so choosing does not move the text.
  it("marks the chosen Dictation / My notes view with a border as well as a tint", () => {
    render(<Tab />);
    for (const name of ["Dictation", "My notes"]) {
      const classes = screen.getByRole("button", { name }).className;
      expect(classes).toContain("border-2 border-transparent");
      expect(classes).toContain(
        "aria-pressed:border-[color:var(--bn-accent-text,currentColor)]"
      );
    }
  });

  it("says what My notes is, as the service does (they are printed, not private)", () => {
    render(<Tab />);
    fireEvent.click(screen.getByRole("button", { name: "My notes" }));
    expect(pressed("My notes")).toBe("true");
    expect(
      screen.getByText("Your notes are added after the last dictated section.")
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Private to you/);
    expect(document.body.textContent).not.toMatch(
      /Not printed in the decision/
    );
  });

  it("says to copy the text out when there is no template", () => {
    render(<Tab templateName={null} />);
    expect(screen.getByText("Copy this into your own document.")).toBeTruthy();
  });

  it("keeps the speech session mounted (hidden) while My notes is shown", () => {
    render(<Tab />);
    fireEvent.click(screen.getByRole("button", { name: "My notes" }));
    const transcript = screen.getByText("Transcript area");
    expect(transcript.closest("[hidden]")).not.toBeNull();
  });

  it("names the section shown, and the dictation list after it", () => {
    render(<Tab />);
    expect(
      screen.getByRole("heading", { level: 2, name: "Summary" })
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "Summary dictation" })
    ).toBeTruthy();
    expect(h.speech.current.visibleSection).toBe("box:Summary");
    fireEvent.click(screen.getByRole("button", { name: /^Reasons/ }));
    expect(
      screen.getByRole("heading", { level: 2, name: "Reasons" })
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "Reasons dictation" })
    ).toBeTruthy();
    expect(h.speech.current.activeSection).toBe("box:Reasons");
    expect(h.speech.current.visibleSection).toBe("box:Reasons");
  });

  it("shows the recording badge only while speech is being captured", () => {
    const view = render(<Tab />);
    expect(screen.queryByText("Recording into this section")).toBeNull();
    view.rerender(<Tab capturing />);
    expect(screen.getByText("Recording into this section")).toBeTruthy();
  });

  describe("Alt+number", () => {
    const press = (init: KeyboardEventInit, target: Element = document.body) =>
      fireEvent.keyDown(target, { altKey: true, ...init });

    it("chooses the section, announces it, and keeps focus where it was", () => {
      render(<Tab />);
      const record = screen.getByRole("button", { name: "Record control" });
      record.focus();
      press({ code: "Digit2", key: "2" }, record);
      expect(pressed(/^Evidence/)).toBe("true");
      expect(h.announce).toHaveBeenCalledWith("Dictating into Evidence");
      expect(document.activeElement).toBe(record);
    });

    it("works with the key's code, so Option+digit on a Mac (which types a character) works", () => {
      render(<Tab />);
      const event = new KeyboardEvent("keydown", {
        altKey: true,
        code: "Digit3",
        key: "£",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        document.body.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(pressed(/^Reasons/)).toBe("true");
    });

    it("works while typing in the editor and while recording", () => {
      render(<Tab recording capturing />);
      const editor = screen.getByLabelText("Notes editor");
      editor.setAttribute("tabindex", "0");
      editor.focus();
      press({ code: "Digit3" }, editor);
      expect(pressed(/^Reasons/)).toBe("true");
      expect(document.activeElement).toBe(editor);
      press({ code: "Digit1" }, editor);
      expect(pressed(/^Summary/)).toBe("true");
    });

    it("does nothing with Ctrl, Meta or Shift as well, or without Alt", () => {
      render(<Tab />);
      press({ code: "Digit2", ctrlKey: true });
      press({ code: "Digit2", metaKey: true });
      press({ code: "Digit2", shiftKey: true });
      fireEvent.keyDown(document.body, { code: "Digit2" });
      expect(pressed(/^Summary/)).toBe("true");
      expect(setActive).not.toHaveBeenCalled();
    });

    it("does nothing for a section there is not", () => {
      render(<Tab />);
      press({ code: "Digit9" });
      press({ code: "Digit0" });
      press({ code: "KeyA" });
      expect(setActive).not.toHaveBeenCalled();
      expect(h.announce).not.toHaveBeenCalled();
    });

    it("is left to the Ask panel when that has the focus", () => {
      render(<Tab />);
      const ask = screen.getByLabelText("Ask");
      const event = new KeyboardEvent("keydown", {
        altKey: true,
        code: "Digit2",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        ask.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(false);
      expect(pressed(/^Summary/)).toBe("true");
    });

    it("listens only while Notes is the tab on show", () => {
      const view = render(<Tab visible={false} />);
      press({ code: "Digit2" });
      expect(pressed(/^Summary/)).toBe("true");
      view.rerender(<Tab visible />);
      press({ code: "Digit2" });
      expect(pressed(/^Evidence/)).toBe("true");
    });

    it("stops listening when the tab is gone", () => {
      const view = render(<Tab />);
      view.unmount();
      press({ code: "Digit2" });
      expect(setActive).not.toHaveBeenCalled();
    });
  });

  describe("a section named in the address", () => {
    it("opens that section, on the Dictation view", () => {
      render(<Tab section="Reasons" />);
      expect(pressed(/^Reasons/)).toBe("true");
      expect(h.speech.current.visibleSection).toBe("box:Reasons");
    });

    it("opens Dictation from My notes", () => {
      const view = render(<Tab />);
      fireEvent.click(screen.getByRole("button", { name: "My notes" }));
      view.rerender(<Tab section="Evidence" />);
      expect(pressed("Dictation")).toBe("true");
      expect(pressed(/^Evidence/)).toBe("true");
    });

    it("leaves the first section for a tag the template does not have", () => {
      render(<Tab section="Nonsense" />);
      expect(pressed(/^Summary/)).toBe("true");
      expect(setActive).not.toHaveBeenCalled();
    });

    it("applies it once: choosing another section is not undone", () => {
      render(<Tab section="Evidence" />);
      fireEvent.click(screen.getByRole("button", { name: /^Reasons/ }));
      expect(pressed(/^Reasons/)).toBe("true");
    });
  });

  describe("sections kept but not printed", () => {
    it("lists them, shows one to read on choosing it, and never dictates into it", () => {
      render(
        <Tab
          notPrinted={[OLD]}
          counts={{ "box:OldFindings": 9 }}
          recording
          capturing
        />
      );
      expect(screen.getByText("Not printed")).toBeTruthy();
      fireEvent.click(
        screen.getByRole("button", { name: "OldFindings, 9 words" })
      );
      expect(
        screen.getByRole("heading", { level: 2, name: "OldFindings" })
      ).toBeTruthy();
      expect(h.speech.current.visibleSection).toBe("box:OldFindings");
      // What is dictated still goes to the section chosen before.
      expect(h.speech.current.activeSection).toBe("box:Summary");
      expect(screen.queryByText("Recording into this section")).toBeNull();
      expect(screen.getByText(/Recording continues into Summary/)).toBeTruthy();
      // The speech component is given it, so what it holds is never dropped.
      expect(h.speech.current.sections.map((s: any) => s.key)).toEqual([
        "box:Summary",
        "box:Evidence",
        "box:Reasons",
        "box:OldFindings",
      ]);
    });

    it("goes back to the printed section when one is chosen, or Alt+number is pressed", () => {
      render(<Tab notPrinted={[OLD]} />);
      fireEvent.click(screen.getByRole("button", { name: /^OldFindings/ }));
      fireEvent.keyDown(document.body, { altKey: true, code: "Digit2" });
      expect(pressed(/^OldFindings/)).toBe("false");
      expect(pressed(/^Evidence/)).toBe("true");
      expect(h.speech.current.visibleSection).toBe("box:Evidence");
    });

    it("still shows the list for a template with one box, so they can be found", () => {
      render(
        <Tab
          sections={[{ key: "background", label: "Background", color: "x" }]}
          notPrinted={[OLD]}
        />
      );
      expect(
        screen.getByRole("navigation", { name: "Sections to dictate" })
      ).toBeTruthy();
      expect(screen.getByText("Not printed")).toBeTruthy();
      // The sentence about the dictated boxes is for more than one box.
      expect(
        screen.queryByText(/These sections are the dictated boxes/)
      ).toBeNull();
    });

    it("lets them get back to the one printed box from a Not printed section", () => {
      render(
        <Tab
          sections={[{ key: "background", label: "Background", color: "x" }]}
          notPrinted={[OLD]}
        />
      );
      expect(pressed(/^Background/)).toBe("true");
      fireEvent.click(screen.getByRole("button", { name: /^OldFindings/ }));
      expect(pressed(/^OldFindings/)).toBe("true");
      expect(pressed(/^Background/)).toBe("false");
      expect(h.speech.current.visibleSection).toBe("box:OldFindings");
      fireEvent.click(screen.getByRole("button", { name: /^Background/ }));
      expect(pressed(/^Background/)).toBe("true");
      expect(pressed(/^OldFindings/)).toBe("false");
      expect(h.speech.current.visibleSection).toBe("background");
    });
  });

  describe("confirmed text", () => {
    const entry = (text: string) => ({
      speaker: "Judge",
      text,
      timestamp: "10:00",
    });

    it("is announced once, when a section shown has a new entry", () => {
      render(<Tab />);
      act(() => h.speech.current.onTranscriptChange({ "box:Summary": [] }));
      expect(h.announce).not.toHaveBeenCalled();
      act(() =>
        h.speech.current.onTranscriptChange({
          "box:Summary": [entry("The appeal is allowed.")],
        })
      );
      expect(h.announce).toHaveBeenCalledTimes(1);
      expect(h.announce).toHaveBeenCalledWith("The appeal is allowed.");
      // An edit is not new text.
      act(() =>
        h.speech.current.onTranscriptChange({
          "box:Summary": [entry("The appeal is dismissed.")],
        })
      );
      expect(h.announce).toHaveBeenCalledTimes(1);
    });

    it("is not announced for a section that is not on show", () => {
      render(<Tab />);
      act(() => h.speech.current.onTranscriptChange({}));
      act(() =>
        h.speech.current.onTranscriptChange({
          "box:Reasons": [entry("Elsewhere.")],
        })
      );
      expect(h.announce).not.toHaveBeenCalled();
    });
  });
});

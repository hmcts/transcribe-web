import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import TranscriptEditor from "@/components/audio/dictation/transcript-editor";
import type { SectionedTranscript } from "@/components/audio/dictation/types";

const INITIAL_TRANSCRIPT: SectionedTranscript = {
  background: [
    {
      speaker: "Judge",
      text: "The hearing starts now.",
      timestamp: "09:00",
      timestampMs: 1000,
    },
  ],
  evidence: [],
  facts: [],
};

function TranscriptEditorHarness() {
  const [transcript, setTranscript] =
    useState<SectionedTranscript>(INITIAL_TRANSCRIPT);

  return (
    <TranscriptEditor
      sectionedTranscript={transcript}
      activeSection="background"
      interimTargetSection={null}
      interimText=""
      isListening={false}
      onTranscriptUpdate={setTranscript}
    />
  );
}

beforeAll(() => {
  Element.prototype.scrollTo = vi.fn();
});

describe("TranscriptEditor accessibility", () => {
  it("renders transcript text as an editable button and ties instructions to the textarea", () => {
    render(<TranscriptEditorHarness />);

    const messageButton = screen.getByRole("button", {
      name: "Judge: The hearing starts now.",
    });

    expect(messageButton.className).toContain("focus-visible:ring-primary");

    fireEvent.click(messageButton);

    const textarea = screen.getByRole("textbox", {
      name: "Edit transcript message from Judge",
    });

    expect(textarea.getAttribute("aria-describedby")).toBe(
      "transcript-message-edit-instructions-background-0"
    );
    expect(
      document.getElementById(
        "transcript-message-edit-instructions-background-0"
      )?.textContent
    ).toContain("Press Ctrl+Enter to save, Esc to cancel");
  });

  it("saves keyboard edits made in the transcript textarea", () => {
    render(<TranscriptEditorHarness />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Judge: The hearing starts now.",
      })
    );

    const textarea = screen.getByRole("textbox", {
      name: "Edit transcript message from Judge",
    });

    fireEvent.change(textarea, {
      target: { value: "The hearing is now in session." },
    });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });

    expect(
      screen.getByRole("button", {
        name: "Judge: The hearing is now in session.",
      })
    ).toBeTruthy();
  });
});

describe("TranscriptEditor in the general section (DIAAT-333)", () => {
  const sectioned = {
    background: [
      {
        speaker: "Judge",
        text: "The claimant was dismissed.",
        timestamp: "00:00",
      },
    ],
    evidence: [],
    facts: [],
  };

  it("names no section, while listening or after", () => {
    render(
      <TranscriptEditor
        sectionedTranscript={sectioned}
        activeSection="background"
        interimTargetSection="background"
        interimText="Judge: and then"
        isListening
        onTranscriptUpdate={() => undefined}
        showSectionNames={false}
      />
    );

    expect(screen.getByText(/The claimant was dismissed/)).toBeTruthy();
    expect(screen.queryByText(/Background/)).toBeNull();
    expect(screen.getByText("Recording")).toBeTruthy();
  });

  it("names the section by default, as the IAC's do", () => {
    render(
      <TranscriptEditor
        sectionedTranscript={sectioned}
        activeSection="background"
        interimTargetSection="background"
        interimText="Judge: and then"
        isListening
        onTranscriptUpdate={() => undefined}
      />
    );

    expect(screen.getByText("Recording to Background")).toBeTruthy();
  });
});

describe("TranscriptEditor with a template's sections (DIAAT-416)", () => {
  const SECTIONS = [
    { key: "background", label: "Background", color: "bg-blue-500" },
    { key: "box:Findings", label: "Findings of fact", color: "bg-amber-500" },
  ];

  it("names each section as the template does, and edits within its own", () => {
    const onTranscriptUpdate = vi.fn();
    render(
      <TranscriptEditor
        sectionedTranscript={{
          background: [
            {
              speaker: "Judge",
              text: "Heard today.",
              timestamp: "09:00",
              timestampMs: 1000,
            },
          ],
          "box:Findings": [
            {
              speaker: "Judge",
              text: "I find it credible.",
              timestamp: "09:01",
              timestampMs: 2000,
            },
          ],
        }}
        sections={SECTIONS}
        activeSection="box:Findings"
        interimTargetSection={null}
        interimText=""
        isListening={false}
        onTranscriptUpdate={onTranscriptUpdate}
      />
    );

    expect(screen.getByText("Background")).toBeTruthy();
    expect(screen.getByText("Findings of fact")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Judge: I find it credible." })
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "I find it wholly credible." },
    });
    fireEvent.keyDown(screen.getByRole("textbox"), {
      key: "Enter",
      ctrlKey: true,
    });

    expect(onTranscriptUpdate).toHaveBeenLastCalledWith({
      background: [expect.objectContaining({ text: "Heard today." })],
      "box:Findings": [
        expect.objectContaining({ text: "I find it wholly credible." }),
      ],
    });
  });

  it("names the section the speech in progress is going to", () => {
    render(
      <TranscriptEditor
        sectionedTranscript={{}}
        sections={SECTIONS}
        activeSection="box:Findings"
        interimTargetSection="box:Findings"
        interimText="Judge: I find"
        isListening
        onTranscriptUpdate={vi.fn()}
      />
    );
    expect(screen.getByText("Recording to Findings of fact")).toBeTruthy();
  });
});

type EditorProps = ComponentProps<typeof TranscriptEditor>;

function EditableTranscript({
  initial,
  onUpdate,
  ...props
}: Partial<EditorProps> & {
  initial: SectionedTranscript;
  onUpdate: (transcript: SectionedTranscript) => void;
}) {
  const [transcript, setTranscript] = useState(initial);

  return (
    <TranscriptEditor
      activeSection="background"
      interimTargetSection={null}
      interimText=""
      isListening={false}
      {...props}
      sectionedTranscript={transcript}
      onTranscriptUpdate={(updated) => {
        onUpdate(updated);
        setTranscript(updated);
      }}
    />
  );
}

function renderEditor(
  initial: SectionedTranscript,
  props: Partial<EditorProps> = {}
) {
  const onUpdate = vi.fn();
  render(
    <EditableTranscript initial={initial} onUpdate={onUpdate} {...props} />
  );
  return onUpdate;
}

const LISTED = {
  speaker: "Judge",
  text: "The appeal is listed today.",
  timestamp: "10:00:00",
  timestampMs: 1_000,
};
const ATTENDED = {
  speaker: "Judge",
  text: "Both parties attend.",
  timestamp: "10:00:30",
  timestampMs: 31_000,
};
const WITNESS = {
  speaker: "Judge",
  text: "The witness gave evidence.",
  timestamp: "10:05:00",
  timestampMs: 301_000,
};
const HEARING: SectionedTranscript = {
  background: [LISTED, ATTENDED],
  evidence: [WITNESS],
  facts: [],
};

const messageButton = ({ speaker, text }: { speaker: string; text: string }) =>
  screen.getByRole("button", { name: `${speaker}: ${text}` });

const editBox = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "Edit transcript message from Judge",
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TranscriptEditor grouping a speaker's messages", () => {
  const twoMessages = (gapMs: number, nextSpeaker = "Judge") => ({
    background: [
      {
        speaker: "Judge",
        text: "First point.",
        timestamp: "10:00:00",
        timestampMs: 1_000,
      },
      {
        speaker: nextSpeaker,
        text: "Second point.",
        timestamp: "10:01:00",
        timestampMs: 1_000 + gapMs,
      },
    ],
  });

  it("shows messages up to a minute apart under one heading, timed by the first", () => {
    renderEditor(twoMessages(60_000));

    expect(screen.getAllByText("Judge")).toHaveLength(1);
    expect(screen.getByText("10:00:00")).toBeTruthy();
    expect(screen.queryByText("10:01:00")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Judge: Second point." })
    ).toBeTruthy();
  });

  it("starts a new heading for a message more than a minute after the last", () => {
    renderEditor(twoMessages(60_001));

    expect(screen.getAllByText("Judge")).toHaveLength(2);
    expect(screen.getByText("10:01:00")).toBeTruthy();
  });

  it("starts a new heading when someone else speaks", () => {
    renderEditor(twoMessages(1_000, "Witness"));

    expect(screen.getAllByText("Judge")).toHaveLength(1);
    expect(screen.getByText("Witness")).toBeTruthy();
    expect(screen.getByText("10:01:00")).toBeTruthy();
  });
});

describe("TranscriptEditor editing a message", () => {
  it("saves the trimmed text in place, leaving the rest, and returns focus to the message", async () => {
    const onUpdate = renderEditor(HEARING);

    fireEvent.click(messageButton(LISTED));
    const box = editBox();
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([
      LISTED.text.length,
      LISTED.text.length,
    ]);

    fireEvent.change(box, {
      target: { value: "  The appeal is listed for today.  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({
      background: [
        { ...LISTED, text: "The appeal is listed for today." },
        ATTENDED,
      ],
      evidence: [WITNESS],
      facts: [],
    });
    expect(screen.queryByRole("textbox")).toBeNull();
    const saved = messageButton({
      speaker: "Judge",
      text: "The appeal is listed for today.",
    });
    await waitFor(() => expect(document.activeElement).toBe(saved));
  });

  it("fits the edit box to its text, in the message's type, with no scroll bar", () => {
    // As a browser measures it: a box of its default height is never measured
    // shorter, so it must be collapsed first to fit a single line.
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.style.height === "0px" ? 36 : 48;
      }
    );
    renderEditor(HEARING);

    fireEvent.click(messageButton(LISTED));

    const box = editBox();
    expect(box.style.height).toBe("36px");
    expect(box.style.overflow).toBe("hidden");
    expect(box.style.fontSize).toBe("inherit");
    expect(box.style.lineHeight).toBe("inherit");
  });

  it("saves with Cmd+Enter as with Ctrl+Enter, adding no new line", () => {
    const onUpdate = renderEditor(HEARING);
    fireEvent.click(messageButton(ATTENDED));
    fireEvent.change(editBox(), {
      target: { value: "Only the appellant attends." },
    });

    expect(fireEvent.keyDown(editBox(), { key: "Enter", metaKey: true })).toBe(
      false
    );

    expect(onUpdate).toHaveBeenCalledWith({
      background: [
        LISTED,
        { ...ATTENDED, text: "Only the appellant attends." },
      ],
      evidence: [WITNESS],
      facts: [],
    });
  });

  it("keeps editing on Enter alone, or on another Ctrl shortcut", () => {
    const onUpdate = renderEditor(HEARING);
    fireEvent.click(messageButton(LISTED));
    const box = editBox();

    expect(fireEvent.keyDown(box, { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(box, { key: "a", ctrlKey: true })).toBe(true);

    expect(onUpdate).not.toHaveBeenCalled();
    expect(editBox()).toBe(box);
  });

  it("drops the change on Escape and returns focus to the message", async () => {
    const onUpdate = renderEditor(HEARING);
    fireEvent.click(messageButton(ATTENDED));
    fireEvent.change(editBox(), {
      target: { value: "Neither party attends." },
    });

    fireEvent.keyDown(editBox(), { key: "Escape" });

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(onUpdate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(messageButton(ATTENDED))
    );
  });

  it("drops the change on Cancel and returns focus to the message", async () => {
    const onUpdate = renderEditor(HEARING);
    fireEvent.click(messageButton(WITNESS));
    fireEvent.change(editBox(), {
      target: { value: "The witness did not attend." },
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(onUpdate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(messageButton(WITNESS))
    );
  });

  it("cancels an edit emptied of text rather than saving an empty message", async () => {
    const onUpdate = renderEditor(HEARING);
    fireEvent.click(messageButton(LISTED));
    fireEvent.change(editBox(), { target: { value: "   " } });

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(messageButton(LISTED))
    );
  });
});

describe("TranscriptEditor deleting a message", () => {
  const deleteButtonOf = (message: { speaker: string; text: string }) =>
    within(messageButton(message).parentElement as HTMLElement).getByRole(
      "button",
      { name: /^(Delete message|Click again to delete)/ }
    );
  const confirmButton = () =>
    screen.getByRole("button", { name: "Click again to delete" });

  it("asks for a second click, then deletes only that message", () => {
    const onUpdate = renderEditor(HEARING);
    const listed = deleteButtonOf(LISTED);

    fireEvent.click(listed);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(confirmButton()).toBe(listed);

    fireEvent.click(listed);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({
      background: [ATTENDED],
      evidence: [WITNESS],
      facts: [],
    });
    expect(
      screen.queryByRole("button", { name: `Judge: ${LISTED.text}` })
    ).toBeNull();
    // The next message moves into the deleted one's place.
    expect(
      screen.queryByRole("button", { name: "Click again to delete" })
    ).toBeNull();
  });

  it("stops asking when the button loses focus", () => {
    const onUpdate = renderEditor(HEARING);
    const listed = deleteButtonOf(LISTED);

    fireEvent.click(listed);
    fireEvent.blur(listed);
    expect(
      screen.queryByRole("button", { name: "Click again to delete" })
    ).toBeNull();

    fireEvent.click(listed);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(confirmButton()).toBe(listed);
  });

  it("asks again, deleting nothing, when another message's button is clicked", () => {
    const onUpdate = renderEditor(HEARING);
    const [listed, attended, witness] = [LISTED, ATTENDED, WITNESS].map(
      deleteButtonOf
    );

    fireEvent.click(listed);
    fireEvent.click(witness);
    expect(confirmButton()).toBe(witness);

    fireEvent.click(listed);
    fireEvent.click(attended);
    expect(confirmButton()).toBe(attended);
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("TranscriptEditor around the transcript", () => {
  const INVITATION = "Click 'Start recording' to begin";

  it("invites the judge to start recording while there is nothing to show, without scrolling", () => {
    renderEditor({});

    expect(screen.getByText(INVITATION)).toBeTruthy();
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled();
  });

  it("names the section to be recorded to instead, once listening", () => {
    renderEditor({}, { isListening: true, activeSection: "evidence" });

    expect(screen.queryByText(INVITATION)).toBeNull();
    expect(screen.getByText("Evidence")).toBeTruthy();
  });

  it("shows speech in progress instead, and scrolls to it", () => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(640);
    renderEditor({}, { interimText: "Judge: good morning" });

    expect(screen.queryByText(INVITATION)).toBeNull();
    expect(screen.getByText("Recording to Background")).toBeTruthy();
    expect(screen.getByText("good morning")).toBeTruthy();
    expect(Element.prototype.scrollTo).toHaveBeenCalledWith({
      top: 640,
      behavior: "smooth",
    });
  });

  it("scrolls to the end of the transcript", () => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(640);
    renderEditor(HEARING);

    expect(Element.prototype.scrollTo).toHaveBeenCalledWith({
      top: 640,
      behavior: "smooth",
    });
  });

  it("scrolls to the end without animation when the reader asks for less motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(640);
    renderEditor(HEARING);

    expect(Element.prototype.scrollTo).toHaveBeenCalledWith({
      top: 640,
      behavior: "auto",
    });
    vi.unstubAllGlobals();
  });

  it("scrolls to the end again as speech arrives and as entries are added", () => {
    const view = (transcript: SectionedTranscript, interimText: string) => (
      <TranscriptEditor
        sectionedTranscript={transcript}
        activeSection="background"
        interimTargetSection={null}
        interimText={interimText}
        isListening
        onTranscriptUpdate={vi.fn()}
      />
    );
    const { rerender } = render(view(HEARING, ""));
    const scrollTo = vi.mocked(Element.prototype.scrollTo);
    scrollTo.mockClear();

    rerender(view(HEARING, "Judge: the witness"));
    expect(scrollTo).toHaveBeenCalledTimes(1);

    rerender(
      view({ ...HEARING, facts: [{ ...WITNESS, text: "It is found." }] }, "")
    );
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("names the section once while listening before anything is kept", () => {
    renderEditor({}, { isListening: true, interimText: "Judge: good morning" });

    expect(screen.getAllByText("Background")).toHaveLength(1);
  });

  it("names a section with nothing yet ahead of the speech going to it", () => {
    renderEditor(
      { background: [LISTED] },
      {
        interimTargetSection: "evidence",
        interimText: "Judge: the witness arrived",
        isListening: true,
      }
    );

    expect(screen.getByText("Evidence")).toBeTruthy();
    expect(screen.getByText("Recording to Evidence")).toBeTruthy();
  });

  it("names a section shown already only once when speech goes to it", () => {
    renderEditor(HEARING, {
      interimTargetSection: "background",
      interimText: "Judge: and more",
      isListening: true,
    });

    expect(screen.getAllByText("Background")).toHaveLength(1);
  });

  it("names no section ahead of speech that has not begun", () => {
    renderEditor(
      { background: [LISTED] },
      { activeSection: "evidence", isListening: true }
    );

    expect(screen.queryByText("Evidence")).toBeNull();
  });

  it("shows what was said before a switch under its section, and the rest under the new one (DIAAT-417)", () => {
    renderEditor(
      { background: [LISTED] },
      {
        activeSection: "evidence",
        interimTargetSection: "evidence",
        interimEarlier: [
          { section: "background", text: "the appellant arrived" },
        ],
        interimText: "Judge: and gave evidence",
        isListening: true,
      }
    );

    expect(screen.getByText("Recording to Background")).toBeTruthy();
    expect(screen.getByText("the appellant arrived")).toBeTruthy();
    expect(screen.getByText("Recording to Evidence")).toBeTruthy();
    expect(screen.getByText("and gave evidence")).toBeTruthy();
  });

  it("shows nothing said before a switch once no speech is in progress", () => {
    renderEditor(
      { background: [LISTED] },
      {
        interimEarlier: [
          { section: "background", text: "the appellant arrived" },
        ],
      }
    );

    expect(screen.queryByText("the appellant arrived")).toBeNull();
  });

  it("shows speech for a section not on the page under the first", () => {
    renderEditor(
      {},
      {
        interimEarlier: [{ section: "box:Withdrawn", text: "as noted" }],
        interimText: "Judge: today",
      }
    );

    expect(screen.getAllByText("Recording to Background")).toHaveLength(2);
    expect(screen.getByText("as noted")).toBeTruthy();
  });

  it("keeps a colon said within the speech in progress", () => {
    renderEditor({}, { interimText: "Judge: the hearing resumed at 2: 30" });

    expect(screen.getByText("Judge")).toBeTruthy();
    expect(screen.getByText("the hearing resumed at 2: 30")).toBeTruthy();
  });
});

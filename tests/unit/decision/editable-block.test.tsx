import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  blockName,
  EDITED_SUFFIX,
  EditableBlock,
  type EditableBlockProps,
  editedSuffix,
} from "@/components/workspace/decision/editable-block";
import { readParagraphs } from "@/lib/decision/paragraphs";
import type { Block } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import "../workspace/dom-matchers";

// DIAAT-539 AC 1.2.1 and 1.2.2, DA-10, DA-18, AC-X1, AC-X3, AC-X6. Typing itself is exercised in
// the browser check (jsdom does not run the browser's editing commands); here the events the
// component guards are fired and the DOM it keeps is read.

function block(over: Partial<Block> = {}): Block {
  return {
    tag: "Reasons",
    label: "Reasons",
    kind: "dictated",
    source: { kind: "notes", text: "Reasons", section_index: 2 },
    state: "filled",
    paragraphs: [{ text: "First paragraph." }, { text: "Second paragraph." }],
    editable: true,
    edited: false,
    source_changed: false,
    ...over,
  };
}

function setup(props: Partial<EditableBlockProps> = {}) {
  const onParagraphs = vi.fn();
  const view = render(
    <EditableBlock block={block()} onParagraphs={onParagraphs} {...props} />
  );
  const box = screen.getByRole("textbox") as HTMLElement;
  return { ...view, box, onParagraphs };
}

/** The text of the elements an element's aria-describedby names. */
function descriptionOf(el: HTMLElement): string {
  return (el.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();
}

function caret(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = window.getSelection() as Selection;
  selection.removeAllRanges();
  selection.addRange(range);
}

const paragraphsOf = (box: HTMLElement) => readParagraphs(box);

function dataTransfer(items: Record<string, string>) {
  return {
    getData: (type: string) => items[type] ?? "",
    types: Object.keys(items),
  };
}

afterEach(() => {
  delete (document as any).execCommand;
  window.getSelection()?.removeAllRanges();
});

describe("structure (DA-18)", () => {
  it("is a group named by the label holding one textbox with the editing attributes", () => {
    const { box, container } = setup();
    const group = screen.getByRole("group", {
      name: "Reasons (from your notes)",
    });
    expect(group.contains(box)).toBe(true);
    expect(container.querySelectorAll("[role=textbox]")).toHaveLength(1);
    expect(box).toHaveAttribute("contenteditable", "true");
    expect(box).toHaveAttribute("aria-multiline", "true");
    expect(box).toHaveAttribute("spellcheck", "true");
    expect(box).toHaveAttribute("lang", "en-GB");
    expect(box).not.toHaveAttribute("aria-readonly");
    expect(
      screen.getByRole("textbox", { name: "Reasons (from your notes)" })
    ).toBe(box);
  });

  it("has one div per paragraph", () => {
    const { box } = setup();
    expect([...box.children].map((c) => c.tagName)).toEqual(["DIV", "DIV"]);
    expect(paragraphsOf(box)).toEqual([
      "First paragraph.",
      "Second paragraph.",
    ]);
  });

  it("describes the group and the textbox by the source sentence when one is given", () => {
    render(
      <>
        <span id="src">From your notes: Reasons.</span>
        <EditableBlock block={block()} describedBy="src" />
      </>
    );
    expect(descriptionOf(screen.getByRole("textbox"))).toBe(
      "From your notes: Reasons."
    );
    expect(descriptionOf(screen.getByRole("group"))).toBe(
      "From your notes: Reasons."
    );
  });

  it("takes its name from the margin label's id when one is given", () => {
    render(
      <>
        <span id="margin">Your notes: Reasons</span>
        <EditableBlock block={block()} labelledBy="margin" />
      </>
    );
    expect(
      screen.getByRole("textbox", { name: "Your notes: Reasons" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: "Your notes: Reasons" })
    ).toBeInTheDocument();
  });

  it("draws a paragraph's list label as a non-editable span that is read as text", () => {
    const { box } = setup({
      block: block({
        paragraphs: [
          { text: "Protection claim", label: "(a)", left_indent_pt: 36 },
        ],
      }),
    });
    const label = box.querySelector("[contenteditable=false]") as HTMLElement;
    expect(label).toHaveTextContent("(a)");
    expect(label.tagName).toBe("SPAN");
    expect(box).toHaveTextContent("(a) Protection claim");
    expect((box.firstElementChild as HTMLElement).style.marginLeft).toBe(
      "36pt"
    );
    // The label is not the judge's words.
    expect(paragraphsOf(box)).toEqual(["Protection claim"]);
  });

  it.each([
    ["editable", {}],
    ["read only", { readOnly: true }],
    [
      "a gap",
      { block: block({ state: "gap", paragraphs: [{ text: "[Reasons]" }] }) },
    ],
    ["edited", { block: block({ edited: true }) }],
  ] as [
    string,
    Partial<EditableBlockProps>,
  ][])("puts the chip, the margin label and notices beside the textbox, never inside it: %s", (_name, props) => {
    const { box } = setup({
      ...props,
      source: <span data-testid="source">Margin</span>,
      chip: (
        <>
          <button type="button">Chip</button>
          <a href="/x">Link</a>
        </>
      ),
    });
    expect(
      box.querySelectorAll("button, a, input, select, textarea, [tabindex]")
    ).toHaveLength(0);
    const group = box.parentElement as HTMLElement;
    expect(group).toHaveAttribute("role", "group");
    expect(group.querySelector("button")).not.toBeNull();
    expect(group.querySelector("a")).not.toBeNull();
    expect(screen.getByTestId("source").parentElement).toBe(group);
  });
});

describe("read only", () => {
  it("is not editable, says so, and keeps the textbox role", () => {
    const { box } = setup({ readOnly: true });
    expect(box).toHaveAttribute("contenteditable", "false");
    expect(box).toHaveAttribute("aria-readonly", "true");
    expect(box).toHaveAttribute("role", "textbox");
    expect(box).toHaveAttribute("aria-multiline", "true");
    expect(box).toHaveAttribute("spellcheck", "false");
    expect(box).not.toHaveAttribute("tabindex");
  });

  it("is read only for a question block, which the judge changes in Details", () => {
    const { box } = setup({
      block: block({ kind: "question", editable: false }),
    });
    expect(box).toHaveAttribute("contenteditable", "false");
    expect(box).toHaveAttribute("aria-readonly", "true");
  });

  it("ignores a paste and reports nothing", () => {
    const { box, onParagraphs } = setup({ readOnly: true });
    caret(box.firstElementChild?.firstChild as Node, 0);
    fireEvent.paste(box, {
      clipboardData: dataTransfer({ "text/plain": "x" }),
    });
    expect(paragraphsOf(box)).toEqual([
      "First paragraph.",
      "Second paragraph.",
    ]);
    expect(onParagraphs).not.toHaveBeenCalled();
  });
});

describe("plain text only (DA-10)", () => {
  it.each([
    "formatBold",
    "formatItalic",
    "formatUnderline",
    "formatStrikeThrough",
  ])("cancels beforeinput %s, so Ctrl+B and Ctrl+I do nothing", (inputType) => {
    const { box } = setup();
    const event = new InputEvent("beforeinput", {
      inputType,
      cancelable: true,
      bubbles: true,
    });
    box.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    "insertOrderedList",
    "insertUnorderedList",
    "insertLink",
  ])("cancels beforeinput %s", (inputType) => {
    const { box } = setup();
    const event = new InputEvent("beforeinput", {
      inputType,
      cancelable: true,
      bubbles: true,
    });
    box.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    "insertText",
    "insertParagraph",
    "deleteContentBackward",
    "deleteContentForward",
    "historyUndo",
    "historyRedo",
    "insertCompositionText",
  ])("lets beforeinput %s through", (inputType) => {
    const { box } = setup();
    const event = new InputEvent("beforeinput", {
      inputType,
      cancelable: true,
      bubbles: true,
    });
    box.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("cancels a paste and puts in the clipboard's plain text, newlines becoming paragraphs", () => {
    const { box, onParagraphs } = setup({
      block: block({ paragraphs: [{ text: "Start end" }] }),
    });
    caret(box.firstElementChild?.firstChild as Node, 6);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, {
      clipboardData: dataTransfer({
        "text/html":
          '<p style="font-weight:bold"><b>Bold</b> one</p><p>two</p>',
        "text/plain": "one\r\ntwo\nthree",
      }),
    });
    act(() => {
      box.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(box.querySelector("b, strong, p, style, [style]")).toBeNull();
    expect(paragraphsOf(box)).toEqual(["Start one", "two", "threeend"]);
    expect(onParagraphs).toHaveBeenLastCalledWith([
      "Start one",
      "two",
      "threeend",
    ]);
  });

  it("pastes HTML-looking text as text", () => {
    const { box } = setup({ block: block({ paragraphs: [{ text: "" }] }) });
    caret(box.firstElementChild as Node, 0);
    fireEvent.paste(box, {
      clipboardData: dataTransfer({
        "text/plain": '<img src=x onerror="alert(1)">',
      }),
    });
    expect(box.querySelector("img")).toBeNull();
    expect(paragraphsOf(box)).toEqual(['<img src=x onerror="alert(1)">']);
  });

  it("pastes nothing when the clipboard has no plain text, and still cancels the paste", () => {
    const { box, onParagraphs } = setup();
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, {
      clipboardData: dataTransfer({ "text/html": "<b>only html</b>" }),
    });
    act(() => {
      box.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(paragraphsOf(box)).toEqual([
      "First paragraph.",
      "Second paragraph.",
    ]);
    expect(onParagraphs).not.toHaveBeenCalled();
  });

  it("uses the browser's insert commands when it has them, so that undo works", () => {
    const exec = vi.fn(() => true);
    (document as any).execCommand = exec;
    const { box } = setup();
    caret(box.firstElementChild?.firstChild as Node, 2);
    fireEvent.paste(box, {
      clipboardData: dataTransfer({ "text/plain": "a\nb" }),
    });
    expect(exec.mock.calls).toEqual([
      ["insertText", false, "a"],
      ["insertParagraph"],
      ["insertText", false, "b"],
    ]);
  });

  it("cancels a drop of rich content and puts in its plain text", () => {
    const { box } = setup({ block: block({ paragraphs: [{ text: "ab" }] }) });
    caret(box.firstElementChild?.firstChild as Node, 1);
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.assign(event, {
      dataTransfer: dataTransfer({
        "text/html": "<b>X</b>",
        "text/plain": "X",
      }),
    });
    act(() => {
      box.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(box.querySelector("b")).toBeNull();
    expect(paragraphsOf(box)).toEqual(["aXb"]);
  });

  it("cancels a drop that holds no text", () => {
    const { box } = setup();
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: dataTransfer({}) });
    act(() => {
      box.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(paragraphsOf(box)).toEqual([
      "First paragraph.",
      "Second paragraph.",
    ]);
  });

  it("does not let the box's own text be dragged out", () => {
    const { box } = setup();
    const event = new Event("dragstart", { bubbles: true, cancelable: true });
    box.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("keyboard", () => {
  it("lets Tab leave the textbox: no trap, no Tab character", async () => {
    const user = userEvent.setup();
    render(
      <>
        <EditableBlock block={block()} />
        <button type="button">After</button>
      </>
    );
    await user.tab();
    const box = screen.getByRole("textbox");
    expect(box).toHaveFocus();
    const keydown = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    box.dispatchEvent(keydown);
    expect(keydown.defaultPrevented).toBe(false);
    await user.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
    expect(box.textContent).not.toContain("\t");
  });

  it("is reached by Tab and by no other tab stop inside", async () => {
    const user = userEvent.setup();
    const { box } = setup({
      chip: <button type="button">Chip</button>,
    });
    await user.tab();
    expect(box).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Chip" })).toHaveFocus();
  });

  describe("joining paragraphs that have a label", () => {
    const twoLabelled = () =>
      block({
        paragraphs: [
          { text: "Alpha", label: "(a)" },
          { text: "Beta", label: "(b)" },
        ],
      });

    it("joins two paragraphs on Backspace at the start of the second, keeping the first's label", () => {
      const { box, onParagraphs } = setup({ block: twoLabelled() });
      const second = box.children[1];
      caret(second.lastChild as Node, 0);
      const event = new KeyboardEvent("keydown", {
        key: "Backspace",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        box.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(box.children).toHaveLength(1);
      expect(paragraphsOf(box)).toEqual(["AlphaBeta"]);
      expect(box).toHaveTextContent("(a) AlphaBeta");
      expect(box).not.toHaveTextContent("(b)");
      expect(onParagraphs).toHaveBeenLastCalledWith(["AlphaBeta"]);
      // The caret stays where the two met.
      const range = (window.getSelection() as Selection).getRangeAt(0);
      expect(range.collapsed).toBe(true);
    });

    it("does not delete the label of the first paragraph on Backspace at its start", () => {
      const { box, onParagraphs } = setup({ block: twoLabelled() });
      caret(box.children[0].lastChild as Node, 0);
      const event = new KeyboardEvent("keydown", {
        key: "Backspace",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        box.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(box).toHaveTextContent("(a) Alpha(b) Beta");
      expect(onParagraphs).not.toHaveBeenCalled();
    });

    it.each([
      ["Shift+Backspace", { key: "Backspace", shiftKey: true }],
      ["Ctrl+Backspace", { key: "Backspace", ctrlKey: true }],
      ["Alt+Backspace", { key: "Backspace", altKey: true }],
    ])("joins on %s at the start of a labelled paragraph, as a plain Backspace does", (_name, init) => {
      const { box, onParagraphs } = setup({ block: twoLabelled() });
      caret(box.children[1].lastChild as Node, 0);
      const event = new KeyboardEvent("keydown", {
        ...init,
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        box.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(paragraphsOf(box)).toEqual(["AlphaBeta"]);
      expect(box).not.toHaveTextContent("(b)");
      expect(onParagraphs).toHaveBeenLastCalledWith(["AlphaBeta"]);
    });

    it.each([
      ["Shift+Delete", { key: "Delete", shiftKey: true }],
      ["Ctrl+Delete", { key: "Delete", ctrlKey: true }],
    ])("joins on %s at the end of a paragraph before a labelled one", (_name, init) => {
      const { box } = setup({ block: twoLabelled() });
      caret(box.children[0].lastChild as Node, 5);
      const event = new KeyboardEvent("keydown", {
        ...init,
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        box.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(paragraphsOf(box)).toEqual(["AlphaBeta"]);
    });

    it("leaves Ctrl+Backspace in the middle of a word to the browser", () => {
      const { box } = setup({ block: twoLabelled() });
      caret(box.children[1].lastChild as Node, 2);
      const event = new KeyboardEvent("keydown", {
        key: "Backspace",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      box.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });

    it("leaves Backspace in the middle of a word to the browser", () => {
      const { box } = setup({ block: twoLabelled() });
      caret(box.children[1].lastChild as Node, 2);
      const event = new KeyboardEvent("keydown", {
        key: "Backspace",
        bubbles: true,
        cancelable: true,
      });
      box.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });

    it("joins on Delete at the end of a paragraph, dropping the next one's label", () => {
      const { box, onParagraphs } = setup({ block: twoLabelled() });
      const first = box.children[0].lastChild as Text;
      caret(first, first.data.length);
      const event = new KeyboardEvent("keydown", {
        key: "Delete",
        bubbles: true,
        cancelable: true,
      });
      act(() => {
        box.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
      expect(paragraphsOf(box)).toEqual(["AlphaBeta"]);
      expect(box).not.toHaveTextContent("(b)");
      expect(onParagraphs).toHaveBeenLastCalledWith(["AlphaBeta"]);
    });

    it("joins an empty first paragraph with the text of the next", () => {
      const { box } = setup({
        block: block({
          paragraphs: [
            { text: "", label: "(a)" },
            { text: "Beta", label: "(b)" },
          ],
        }),
      });
      caret(box.children[1].lastChild as Node, 0);
      act(() => {
        box.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Backspace",
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(paragraphsOf(box)).toEqual(["Beta"]);
      expect(box.querySelector("br")).toBeNull();
    });

    it("leaves Backspace between paragraphs with no label to the browser", () => {
      const { box } = setup();
      caret(box.children[1].firstChild as Node, 0);
      const event = new KeyboardEvent("keydown", {
        key: "Backspace",
        bubbles: true,
        cancelable: true,
      });
      box.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });
  });
});

describe("reporting", () => {
  it("reports the paragraphs on input and on blur, labels left out", () => {
    const { box, onParagraphs } = setup({
      block: block({ paragraphs: [{ text: "Alpha", label: "(a)" }] }),
    });
    (box.firstElementChild?.lastChild as Text).data = "Alpha edited";
    fireEvent.input(box);
    expect(onParagraphs).toHaveBeenLastCalledWith(["Alpha edited"]);
    onParagraphs.mockClear();
    fireEvent.blur(box);
    expect(onParagraphs).toHaveBeenCalledWith(["Alpha edited"]);
  });

  it("does not save anything itself", () => {
    // The only output is the callback: no fetch, no storage.
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { box } = setup();
    fireEvent.input(box);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("what the server sends back", () => {
  const edited = (...texts: string[]) =>
    block({ paragraphs: texts.map((text) => ({ text })) });

  it("draws the block when it is not focused and its words change", () => {
    const { rerender, box } = setup();
    rerender(<EditableBlock block={edited("Changed by someone else")} />);
    expect(paragraphsOf(box)).toEqual(["Changed by someone else"]);
  });

  it("never re-renders the focused block when the server's text equals the local text", async () => {
    const user = userEvent.setup();
    const { rerender, box } = setup();
    await user.tab();
    expect(box).toHaveFocus();
    const before = box.firstElementChild;
    const text = before?.firstChild as Text;
    caret(text, 3);
    // The judge types; the server then answers with the same words and a new object.
    text.data = "First paragraph. More";
    fireEvent.input(box);
    rerender(
      <EditableBlock
        block={edited("First paragraph. More", "Second paragraph.")}
      />
    );
    expect(box.firstElementChild).toBe(before);
    expect(box.firstElementChild?.firstChild).toBe(text);
    expect(box).toHaveFocus();
    expect((window.getSelection() as Selection).anchorNode).toBe(text);
  });

  it("does not touch the DOM when the server sends the same block again", async () => {
    const user = userEvent.setup();
    const { rerender, box } = setup();
    await user.tab();
    const before = box.firstElementChild;
    rerender(
      <EditableBlock block={edited("First paragraph.", "Second paragraph.")} />
    );
    expect(box.firstElementChild).toBe(before);
  });

  it("leaves the focused block alone when the server's words differ, and says so", async () => {
    const user = userEvent.setup();
    const onServerValueChange = vi.fn();
    const { rerender, box } = setup({ onServerValueChange });
    await user.tab();
    const text = box.firstElementChild?.firstChild as Text;
    text.data = "My local words";
    rerender(
      <EditableBlock
        block={edited("Theirs", "Second paragraph.")}
        onServerValueChange={onServerValueChange}
      />
    );
    expect(paragraphsOf(box)[0]).toBe("My local words");
    expect(onServerValueChange).toHaveBeenCalledWith([
      "Theirs",
      "Second paragraph.",
    ]);
  });

  it("tells the owner, and does not overwrite, when an unfocused block has local words the server does not", () => {
    const onServerValueChange = vi.fn();
    const { rerender, box } = setup({ onServerValueChange });
    (box.firstElementChild?.firstChild as Text).data = "Unsaved words";
    rerender(
      <EditableBlock
        block={edited("Theirs")}
        onServerValueChange={onServerValueChange}
      />
    );
    expect(paragraphsOf(box)).toEqual(["Unsaved words", "Second paragraph."]);
    expect(onServerValueChange).toHaveBeenCalledWith(["Theirs"]);
  });

  it("leaves the focused block with the judge's words alone with no owner to tell", async () => {
    const user = userEvent.setup();
    const { rerender, box } = setup();
    await user.tab();
    (box.firstElementChild?.firstChild as Text).data = "Typed";
    rerender(<EditableBlock block={edited("Theirs")} />);
    expect(paragraphsOf(box)).toEqual(["Typed", "Second paragraph."]);
  });

  it("draws a read-only block again with the new version's words, without telling the owner", () => {
    const onServerValueChange = vi.fn();
    const { rerender, box } = setup({ readOnly: true, onServerValueChange });
    expect(box).toHaveAttribute("contenteditable", "false");
    rerender(
      <EditableBlock
        block={edited("Version one words")}
        readOnly
        onServerValueChange={onServerValueChange}
      />
    );
    expect(paragraphsOf(box)).toEqual(["Version one words"]);
    expect(onServerValueChange).not.toHaveBeenCalled();
  });

  it("draws a block the judge has not touched with the server's words, without telling the owner", () => {
    const onServerValueChange = vi.fn();
    const { rerender, box } = setup({ onServerValueChange });
    rerender(
      <EditableBlock
        block={edited("The source changed")}
        onServerValueChange={onServerValueChange}
      />
    );
    expect(paragraphsOf(box)).toEqual(["The source changed"]);
    expect(onServerValueChange).not.toHaveBeenCalled();
  });

  it("draws a focused block the judge has not touched when the server's words differ", async () => {
    const user = userEvent.setup();
    const onServerValueChange = vi.fn();
    const { rerender, box } = setup({ onServerValueChange });
    await user.tab();
    rerender(
      <EditableBlock
        block={edited("From the server")}
        onServerValueChange={onServerValueChange}
      />
    );
    expect(paragraphsOf(box)).toEqual(["From the server"]);
    expect(onServerValueChange).not.toHaveBeenCalled();
  });

  it("keeps the caret where it was when a focused, untouched block takes the server's words", async () => {
    const user = userEvent.setup();
    const { rerender, box } = setup({});
    await user.tab();
    const text = box.firstElementChild?.firstChild as Text;
    const selection = document.getSelection();
    const range = document.createRange();
    range.setStart(text, 2);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);

    rerender(<EditableBlock block={edited("From the server")} />);

    expect(paragraphsOf(box)).toEqual(["From the server"]);
    expect(document.getSelection()?.anchorOffset).toBe(2);
    expect(box.contains(document.getSelection()?.anchorNode ?? null)).toBe(
      true
    );
  });

  it("keeps the caret in the words, not in the list label, when a labelled paragraph is redrawn", async () => {
    const user = userEvent.setup();
    const labelled = (text: string) =>
      block({ paragraphs: [{ text, label: "(a)" }] });
    const { rerender, box } = setup({ block: labelled("Alpha") });
    await user.tab();
    const label = box.querySelector("[contenteditable=false]") as HTMLElement;
    const words = Array.from(box.firstElementChild?.childNodes ?? []).find(
      (n) => n.nodeType === Node.TEXT_NODE && !label.contains(n)
    ) as Text;
    // At the start of "Alpha", just after the label.
    caret(words, words.data.indexOf("Alpha"));

    rerender(<EditableBlock block={labelled("Alphabet")} />);

    const anchor = document.getSelection()?.anchorNode ?? null;
    expect(paragraphsOf(box)).toEqual(["Alphabet"]);
    expect(box.contains(anchor)).toBe(true);
    const nowLabel = box.querySelector(
      "[contenteditable=false]"
    ) as HTMLElement;
    expect(nowLabel.contains(anchor)).toBe(false);
    const range = document.createRange();
    range.selectNodeContents(box.firstElementChild as Node);
    range.setEnd(anchor as Node, document.getSelection()?.anchorOffset ?? 0);
    expect(range.toString()).toBe(
      (box.firstElementChild?.textContent ?? "").slice(
        0,
        (box.firstElementChild?.textContent ?? "").indexOf("Alphabet")
      )
    );
  });

  it("still tells the owner after a redraw when the judge then edits and the server differs again", () => {
    const onServerValueChange = vi.fn();
    const { rerender, box } = setup({ onServerValueChange });
    rerender(
      <EditableBlock
        block={edited("One")}
        onServerValueChange={onServerValueChange}
      />
    );
    (box.firstElementChild?.firstChild as Text).data = "Mine";
    rerender(
      <EditableBlock
        block={edited("Two")}
        onServerValueChange={onServerValueChange}
      />
    );
    expect(paragraphsOf(box)).toEqual(["Mine"]);
    expect(onServerValueChange).toHaveBeenCalledWith(["Two"]);
  });

  it("takes the server's words on blur once the judge has put the box back as it was", async () => {
    const user = userEvent.setup();
    const { rerender, box } = setup();
    await user.tab();
    const text = box.firstElementChild?.firstChild as Text;
    text.data = "Typed";
    rerender(<EditableBlock block={edited("Theirs")} />);
    expect(paragraphsOf(box)[0]).toBe("Typed");
    text.data = "First paragraph.";
    await user.tab();
    expect(paragraphsOf(box)).toEqual(["Theirs"]);
  });

  it("keeps the judge's own words on blur when the server's were skipped", async () => {
    const user = userEvent.setup();
    const { rerender, box, onParagraphs } = setup();
    await user.tab();
    (box.firstElementChild?.firstChild as Text).data = "Typed";
    rerender(
      <EditableBlock block={edited("Theirs")} onParagraphs={onParagraphs} />
    );
    await user.tab();
    expect(paragraphsOf(box)[0]).toBe("Typed");
    expect(onParagraphs).toHaveBeenLastCalledWith(
      expect.arrayContaining(["Typed"])
    );
  });

  it("draws an unfocused block again when only its labels and marks changed", () => {
    const { rerender, box } = setup({
      block: block({ paragraphs: [{ text: "Alpha" }] }),
    });
    rerender(
      <EditableBlock
        block={block({
          paragraphs: [{ text: "Alpha", label: "(a)", bold: true }],
        })}
      />
    );
    expect(box).toHaveTextContent("(a) Alpha");
  });
});

describe("a box with nothing yet", () => {
  const gap = () =>
    block({
      state: "empty_dictated",
      paragraphs: [{ text: "[Reasons: nothing dictated yet]" }],
    });

  it("shows the marker as a placeholder and starts empty, so the marker is never the judge's words", () => {
    const { box } = setup({ block: gap() });
    expect(box).toHaveTextContent("");
    expect(paragraphsOf(box)).toEqual([]);
    expect(box).toHaveAttribute(
      "data-placeholder",
      "[Reasons: nothing dictated yet]"
    );
    expect(box).toHaveAttribute(
      "aria-placeholder",
      "[Reasons: nothing dictated yet]"
    );
    expect(box).toHaveAttribute("data-empty", "true");
    expect(box.parentElement).toHaveAttribute("data-state", "empty_dictated");
  });

  it("drops the placeholder as soon as there are words", () => {
    const { box } = setup({ block: gap() });
    (box.firstElementChild as HTMLElement).textContent = "Typed";
    fireEvent.input(box);
    expect(box).not.toHaveAttribute("data-empty");
    expect(box.parentElement).toHaveAttribute("data-state", "filled");
  });

  it("is a read-only textbox showing the marker as words when the decision is read only", () => {
    const { box } = setup({ block: gap(), readOnly: true });
    expect(box).toHaveTextContent("[Reasons: nothing dictated yet]");
    expect(box).not.toHaveAttribute("data-placeholder");
  });
});

describe("edited", () => {
  it("says Edited to assistive technology and marks the group", () => {
    setup({ block: block({ edited: true }) });
    expect(screen.getByRole("group")).toHaveAttribute("data-edited", "true");
    expect(screen.getByText("Edited")).toBeInTheDocument();
  });

  it("says nothing for a block with no edit", () => {
    setup();
    expect(screen.queryByText("Edited")).toBeNull();
  });

  it("gives the margin label its sub line", () => {
    expect(editedSuffix({ edited: true })).toBe(" · Edited");
    expect(editedSuffix({ edited: true })).toBe(EDITED_SUFFIX);
    expect(editedSuffix({ edited: false })).toBe("");
  });
});

describe("look (P:393-395, AC-X3)", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const rule = (selector: string) => {
    const at = css.indexOf(`${selector} {`);
    expect(at, selector).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf("}", at));
  };

  it("has the prototype's padding, margin and radius", () => {
    const base = rule(".decision-doc .decision-textbox");
    expect(base).toContain("padding: 2px 6px");
    expect(base).toContain("margin: 0 -6px");
    expect(base).toContain("border-radius: 4px");
  });

  it("changes the background on hover and focus, and adds the 3 px ring on focus-visible", () => {
    expect(rule(".decision-doc .decision-textbox:hover")).toContain(
      "--bn-surface-2"
    );
    expect(rule(".decision-doc .decision-textbox:focus")).toContain(
      "--bn-accent-soft"
    );
    expect(rule(".decision-doc .decision-textbox:focus-visible")).toContain(
      "outline: 3px solid"
    );
  });

  it("collapses spaces and newlines as the Word output and the read-only view do, keeping them only while typing (BD-decision-16-9)", () => {
    expect(rule(".decision-doc .decision-textbox")).not.toContain("pre-wrap");
    expect(
      rule('.decision-doc .decision-textbox[contenteditable="true"]:focus')
    ).toContain("white-space: pre-wrap");
  });

  it("is the class the textbox carries", () => {
    const { box } = setup();
    expect(box.classList.contains("decision-textbox")).toBe(true);
  });
});

describe("axe (AC-X1)", () => {
  it.each([
    ["editable", {}],
    ["read only", { readOnly: true }],
    ["edited", { block: block({ edited: true }) }],
    [
      "a gap placeholder",
      {
        block: block({
          state: "empty_dictated",
          paragraphs: [{ text: "[Reasons: nothing dictated yet]" }],
        }),
      },
    ],
    [
      "with a label and a chip",
      {
        block: block({ paragraphs: [{ text: "Alpha", label: "(a)" }] }),
        chip: <button type="button">Dictate “Reasons”</button>,
      },
    ],
  ] as [
    string,
    Partial<EditableBlockProps>,
  ][])("has nothing axe reports: %s", async (_name, props) => {
    const { container } = render(
      <main>
        <h1>Decision</h1>
        <span id="src">From your notes: Reasons.</span>
        <EditableBlock block={block()} describedBy="src" {...props} />
      </main>
    );
    const violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

describe("the textbox's name (DIAAT-539 AC 1.2.1)", () => {
  it("is the section and where it came from for a box from Notes, the field's name otherwise", () => {
    expect(
      blockName({
        label: "Background",
        source: { kind: "notes", text: "Background" },
      } as never)
    ).toBe("Background (from your notes)");
    expect(
      blockName({
        label: "Anonymity",
        source: { kind: "benchnotes", text: "Written here" },
      } as never)
    ).toBe("Anonymity");
  });
});

// DIAAT-539: what keeps a block's editing surface plain text (DA-10): which edits are refused, how
// clipboard text is put in, and how two paragraphs are joined when a list label is in the way.
// Nothing here reads or writes markup from the clipboard: only `text/plain` ever goes in, as text.

import { LABEL_ATTRIBUTE } from "@/lib/decision/paragraphs";

/** `beforeinput` types that would put formatting or structure other than paragraphs in the text. */
export function isFormattingInput(inputType: string): boolean {
  return (
    inputType.startsWith("format") ||
    inputType === "insertOrderedList" ||
    inputType === "insertUnorderedList" ||
    inputType === "insertHorizontalRule" ||
    inputType === "insertLink" ||
    inputType === "insertFile"
  );
}

/** Plain text from a clipboard or drag payload, line ends made `\n`; `null` when it has none. */
export function plainTextOf(data: DataTransfer | null | undefined) {
  if (!data) return null;
  const text = data.getData("text/plain");
  if (!text) return null;
  return text.replace(/\r\n?/g, "\n");
}

function selectionIn(host: HTMLElement): Range | null {
  const view = host.ownerDocument.defaultView;
  const selection = view?.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return host.contains(range.startContainer) &&
    host.contains(range.endContainer)
    ? range
    : null;
}

function setCaret(host: HTMLElement, range: Range) {
  const selection = host.ownerDocument.defaultView?.getSelection();
  if (!selection) return;
  selection.removeAllRanges();
  selection.addRange(range);
}

/** The paragraph (a child of the textbox) that holds a node. */
export function paragraphOf(host: HTMLElement, node: Node): HTMLElement | null {
  let at: Node | null = node;
  while (at && at.parentNode !== host) at = at.parentNode;
  return at && at.nodeType === 1 ? (at as HTMLElement) : null;
}

function hasWords(para: Element): boolean {
  for (const child of Array.from(para.childNodes)) {
    if (
      child.nodeType === 1 &&
      (child as Element).hasAttribute(LABEL_ATTRIBUTE)
    )
      continue;
    if (child.nodeType === 1 && (child as Element).tagName === "BR") continue;
    if (child.nodeType === 3 && (child as Text).data === "") continue;
    return true;
  }
  return false;
}

/** Splits the paragraph at the caret: what follows moves to a new paragraph after it (no label). */
function splitAt(host: HTMLElement, range: Range): void {
  const doc = host.ownerDocument;
  let para = paragraphOf(host, range.startContainer);
  if (!para) {
    // The caret is in the host itself (nothing was a paragraph yet): make one.
    para = doc.createElement("div");
    para.appendChild(doc.createElement("br"));
    host.appendChild(para);
    range.setStart(para, 0);
    range.collapse(true);
  }
  const tail = doc.createRange();
  tail.setStart(range.startContainer, range.startOffset);
  tail.setEnd(para, para.childNodes.length);
  const rest = tail.extractContents();
  const next = para.cloneNode(false) as HTMLElement;
  next.appendChild(rest);
  if (!hasWords(next)) {
    for (const br of Array.from(next.querySelectorAll("br"))) br.remove();
    next.appendChild(doc.createElement("br"));
  }
  if (!hasWords(para)) {
    for (const br of Array.from(para.querySelectorAll("br"))) br.remove();
    para.appendChild(doc.createElement("br"));
  }
  para.after(next);
  range.setStart(next, 0);
  range.collapse(true);
}

/** Puts text in at the caret with no browser command (used where `execCommand` is missing). */
function insertByRange(host: HTMLElement, text: string): void {
  const doc = host.ownerDocument;
  let range = selectionIn(host);
  if (!range) {
    range = doc.createRange();
    range.selectNodeContents(host);
    range.collapse(false);
  }
  range.deleteContents();
  const lines = text.split("\n");
  lines.forEach((line, at) => {
    if (at > 0) splitAt(host, range);
    if (line === "") return;
    const node = doc.createTextNode(line);
    range.insertNode(node);
    // Where the line went, the placeholder `<br>` is no longer needed.
    const para = paragraphOf(host, node);
    if (para) {
      for (const br of Array.from(para.querySelectorAll(":scope > br"))) {
        br.remove();
      }
    }
    range.setStartAfter(node);
    range.collapse(true);
  });
  setCaret(host, range);
}

function announceInput(host: HTMLElement, inputType: string) {
  host.dispatchEvent(
    new InputEvent("input", { bubbles: true, inputType, cancelable: false })
  );
}

/**
 * Inserts plain text at the caret, replacing the selection; newlines become new paragraphs. In a
 * browser this goes through `execCommand("insertText")` and `("insertParagraph")` so that Ctrl+Z
 * undoes it; where that is missing the DOM is changed directly and an `input` event is sent.
 */
export function insertPlainText(
  host: HTMLElement,
  text: string,
  inputType = "insertFromPaste"
): void {
  const doc = host.ownerDocument;
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (typeof doc.execCommand === "function") {
    const steps: Array<() => boolean> = [];
    lines.forEach((line, at) => {
      if (at > 0) steps.push(() => doc.execCommand("insertParagraph"));
      if (line !== "")
        steps.push(() => doc.execCommand("insertText", false, line));
    });
    if (steps.length === 0) return;
    // If the first step is refused nothing was inserted, so the whole text can go in by hand.
    if (steps[0]()) {
      for (const step of steps.slice(1)) step();
      return;
    }
  }
  insertByRange(host, lines.join("\n"));
  announceInput(host, inputType);
}

/** True when the caret is collapsed and nothing of the judge's words is before it in its paragraph. */
export function atParagraphStart(host: HTMLElement): HTMLElement | null {
  return caretEdge(host, "start");
}

/** The same for the end of the paragraph. */
export function atParagraphEnd(host: HTMLElement): HTMLElement | null {
  return caretEdge(host, "end");
}

function caretEdge(host: HTMLElement, edge: "start" | "end") {
  const range = selectionIn(host);
  if (!range?.collapsed) return null;
  const para = paragraphOf(host, range.startContainer);
  if (!para) return null;
  const probe = host.ownerDocument.createRange();
  if (edge === "start") {
    probe.setStart(para, 0);
    probe.setEnd(range.startContainer, range.startOffset);
  } else {
    probe.setStart(range.startContainer, range.startOffset);
    probe.setEnd(para, para.childNodes.length);
  }
  const holder = host.ownerDocument.createElement("div");
  holder.appendChild(probe.cloneContents());
  return hasWords(holder) ? null : para;
}

/** True when a paragraph starts with a list label. */
export function hasLabel(para: Element): boolean {
  return Array.from(para.children).some((child) =>
    child.hasAttribute(LABEL_ATTRIBUTE)
  );
}

/**
 * Joins `next` onto the end of `prev`: its words move up, its label (if any) goes, and the caret
 * stays where the two met. Used for Backspace at the start of a paragraph and Delete at the end of
 * one when a list label is in the way (the browser would delete or move the label).
 */
export function joinParagraphs(
  host: HTMLElement,
  prev: HTMLElement,
  next: HTMLElement
): void {
  const doc = host.ownerDocument;
  // The `<br>` that held an empty paragraph open is not content.
  if (!hasWords(prev)) {
    for (const br of Array.from(prev.querySelectorAll(":scope > br"))) {
      br.remove();
    }
  }
  const range = doc.createRange();
  range.setStart(prev, prev.childNodes.length);
  range.collapse(true);
  for (const child of Array.from(next.childNodes)) {
    if (child.nodeType === 1) {
      const element = child as Element;
      if (element.hasAttribute(LABEL_ATTRIBUTE)) continue;
      if (element.tagName === "BR" && hasWords(prev)) continue;
    }
    prev.appendChild(child);
  }
  if (!hasWords(prev) && !prev.querySelector(":scope > br")) {
    prev.appendChild(doc.createElement("br"));
  }
  next.remove();
  setCaret(host, range);
}

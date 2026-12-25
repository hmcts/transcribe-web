// DIAAT-539 AC 1.2.1 and 1.2.2: the editing surface of a block is one textbox whose children are one
// `<div>` per paragraph. These are the pure DOM helpers around it: reading the paragraphs back out
// of whatever the browser made of the judge's typing, comparing them, and drawing a block's
// paragraphs into the textbox. Text is only ever set as text (DA-2): nothing here builds markup from
// what a template or a judge wrote.

import type { Paragraph } from "@/lib/decision/types";

/** The attribute that marks a paragraph's list label ("(a)"): read as text, never part of the words. */
export const LABEL_ATTRIBUTE = "data-paragraph-label";

const BLOCK_TAGS = new Set([
  "DIV",
  "P",
  "LI",
  "UL",
  "OL",
  "BLOCKQUOTE",
  "PRE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "TABLE",
  "TR",
  "TD",
  "TH",
  "SECTION",
  "ARTICLE",
]);

/** A node the judge cannot edit and that is not their words: the paragraph's list label. */
function isLabel(node: Node): boolean {
  return (
    node.nodeType === 1 &&
    ((node as Element).getAttribute("contenteditable") === "false" ||
      (node as Element).hasAttribute(LABEL_ATTRIBUTE))
  );
}

/**
 * The text of each paragraph of a textbox, labels left out.
 *
 * The browser decides the shape of the DOM while someone types (a `<div>` per paragraph in the
 * browsers this app supports, but also nested divs, a stray `<br>`, or text straight in the host
 * after everything was deleted), so this reads any of them:
 *  - each block element holding text is one paragraph; blocks nested in blocks are flattened;
 *  - text and inline elements that sit directly in the host are one paragraph;
 *  - an empty `<div><br></div>` is one empty paragraph; a `<br>` between text splits it; the `<br>`
 *    the browser keeps at the end of a line is not a break;
 *  - a newline that is part of a text node is kept (it is the template's own text);
 *  - the empty paragraphs at the end are dropped (an Enter at the end says nothing), as the API does.
 */
export function readParagraphs(host: Element): string[] {
  const out: string[] = [];

  function walk(parent: Node, isRoot: boolean) {
    const before = out.length;
    // The lines of the paragraph being read; `null` when no text or break was seen yet.
    let lines: string[] | null = null;
    let endsWithBreak = false;

    const flush = () => {
      if (lines === null) return;
      if (endsWithBreak && lines.length > 1 && lines[lines.length - 1] === "") {
        lines.pop();
      }
      out.push(...lines);
      lines = null;
      endsWithBreak = false;
    };
    const current = (): string[] => {
      if (lines === null) lines = [""];
      return lines;
    };
    const inline = (node: Node) => {
      for (const child of Array.from(node.childNodes)) {
        if (isLabel(child)) continue;
        if (child.nodeType === 3) {
          const open = current();
          open[open.length - 1] += (child as Text).data;
          endsWithBreak = false;
        } else if (child.nodeType === 1) {
          const element = child as Element;
          if (element.tagName === "BR") {
            current().push("");
            endsWithBreak = true;
          } else if (BLOCK_TAGS.has(element.tagName)) {
            flush();
            walk(element, false);
          } else {
            inline(element);
          }
        }
      }
    };

    inline(parent);
    flush();
    // A block with nothing in it (an empty `<div>`, or one holding only its label) is an empty paragraph.
    if (!isRoot && out.length === before) out.push("");
  }

  walk(host, true);

  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

/** The paragraphs are the same words, ignoring the empty ones at the end. */
export function sameParagraphs(a: readonly string[], b: readonly string[]) {
  const trim = (list: readonly string[]) => {
    let end = list.length;
    while (end > 0 && list[end - 1] === "") end -= 1;
    return end;
  };
  const endA = trim(a);
  const endB = trim(b);
  if (endA !== endB) return false;
  for (let at = 0; at < endA; at += 1) {
    if (a[at] !== b[at]) return false;
  }
  return true;
}

function paragraphStyle(paragraph: Paragraph, host: HTMLElement) {
  const style = host.style;
  if (paragraph.left_indent_pt) {
    style.marginLeft = `${paragraph.left_indent_pt}pt`;
  }
  if (paragraph.bold) style.fontWeight = "700";
  if (paragraph.italic) style.fontStyle = "italic";
  if (paragraph.underline) style.textDecoration = "underline";
}

/**
 * Draws a block's paragraphs into a textbox, replacing what it holds: one `<div>` per paragraph,
 * its list label (if any) a `contenteditable="false"` span read as text, its runs as styled spans.
 * An empty paragraph holds a `<br>` so that it has a line and can take the caret. With no paragraphs
 * the textbox gets one empty paragraph (the caret needs somewhere to go).
 */
export function renderParagraphs(
  host: HTMLElement,
  paragraphs: readonly Paragraph[]
) {
  const doc = host.ownerDocument;
  const nodes: HTMLElement[] = [];
  const list = paragraphs.length > 0 ? paragraphs : [{ text: "" }];
  for (const paragraph of list) {
    const div = doc.createElement("div");
    paragraphStyle(paragraph, div);
    if (paragraph.label) {
      const label = doc.createElement("span");
      label.setAttribute("contenteditable", "false");
      label.setAttribute(LABEL_ATTRIBUTE, "");
      // The space is text, not a margin, so a copy and a screen reader keep it.
      label.textContent = `${paragraph.label} `;
      div.appendChild(label);
    }
    const runs = paragraph.runs?.filter((run) => run.text !== "");
    if (runs && runs.length > 0) {
      for (const run of runs) {
        const span = doc.createElement("span");
        if (run.bold) span.style.fontWeight = "700";
        if (run.italic) span.style.fontStyle = "italic";
        span.textContent = run.text;
        div.appendChild(span);
      }
    } else if (paragraph.text !== "") {
      div.appendChild(doc.createTextNode(paragraph.text));
    }
    if (paragraph.text === "" && !(runs && runs.length > 0)) {
      div.appendChild(doc.createElement("br"));
    }
    nodes.push(div);
  }
  host.replaceChildren(...nodes);
}

"use client";

import {
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  readParagraphs,
  renderParagraphs,
  sameParagraphs,
} from "@/lib/decision/paragraphs";
import {
  atParagraphEnd,
  atParagraphStart,
  hasLabel,
  insertPlainText,
  isFormattingInput,
  joinParagraphs,
  plainTextOf,
} from "@/lib/decision/plain-edit";
import type { Block } from "@/lib/decision/types";

// DIAAT-539 AC 1.2.1 and 1.2.2, DA-10, DA-18: a block of the decision you can edit in place.
//
// The shape is a group (named by the block's label, described by its source sentence) that holds
// ONE textbox and, after it, whatever else belongs to the block: the margin label, the gap chip, the
// quote controls, the "source changed" notice. Nothing interactive is inside the textbox (axe
// `nested-interactive`): its children are one `<div>` per paragraph, a list label is a
// `contenteditable="false"` span that is read as text.
//
// The text is plain: formatting is refused, a paste or a drop puts in the clipboard's `text/plain`
// only. React does not control the textbox's content: the DOM is the judge's while they type, and
// it is drawn from the block only when the block is not focused or the server's text changed under
// it. The component reports the paragraphs on input and on blur; it saves nothing (`decision-17`).

/** The words after the margin label's source line once the block has an edit (DA-11). */
export const EDITED_SUFFIX = " · Edited";

/** `" · Edited"` for a block the judge has edited, else nothing: for the margin label's sub line. */
export function editedSuffix(block: Pick<Block, "edited">): string {
  return block.edited ? EDITED_SUFFIX : "";
}

/**
 * The textbox's name (DIAAT-539 AC 1.2.1): the section or field name, and for a box from Notes where
 * it came from, as "Background (from your notes)".
 */
export function blockName(block: Pick<Block, "label" | "source">): string {
  return block.source.kind === "notes"
    ? `${block.label} (from your notes)`
    : block.label;
}

/** True when an editable block prints a marker (a gap, nothing dictated yet): it shows as a placeholder. */
export function showsPlaceholder(block: Block, readOnly: boolean): boolean {
  return (
    !readOnly &&
    block.editable &&
    (block.state === "gap" || block.state === "empty_dictated")
  );
}

export interface EditableBlockProps {
  block: Block;
  /** An issued decision or an older version: the textbox is `contenteditable="false"`. */
  readOnly?: boolean;
  align?: CSSProperties["textAlign"];
  /** The id of the element that names the block (the margin label of `decision-12`); the label's own text is used when absent. */
  labelledBy?: string;
  /** The id of the block's source sentence (`decision-12`, DA-18). */
  describedBy?: string;
  /** The margin label (`decision-12`): before the textbox. */
  source?: ReactNode;
  /** "Show answers from Details" is on and this block is one (`decision-12`): marked on screen. */
  highlight?: boolean;
  /** What sits after the textbox: the gap chip, quote controls, notices. Never inside it. */
  chip?: ReactNode;
  /** The text of each paragraph (labels left out), on every input and on blur. */
  onParagraphs?: (paragraphs: string[]) => void;
  /**
   * The server's paragraphs differ from what is in the textbox and the block has new text from the
   * server. When this is given the textbox is left as it is and the owner decides (`decision-17`).
   */
  onServerValueChange?: (serverParagraphs: string[]) => void;
  /**
   * Change it to draw the server's words into the box again, whatever the judge has typed (`decision-17`:
   * "Use the latest" after a conflict). Not drawn for the value it has on first render.
   */
  redrawKey?: number;
}

function pointRange(event: DragEvent<HTMLElement>): Range | null {
  const doc = event.currentTarget.ownerDocument as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number
    ) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (doc.caretPositionFromPoint) {
    const position = doc.caretPositionFromPoint(event.clientX, event.clientY);
    if (!position) return null;
    const range = doc.createRange();
    range.setStart(position.offsetNode, position.offset);
    range.collapse(true);
    return range;
  }
  return doc.caretRangeFromPoint?.(event.clientX, event.clientY) ?? null;
}

export function EditableBlock({
  block,
  readOnly = false,
  align,
  labelledBy,
  describedBy,
  source,
  highlight,
  chip,
  onParagraphs,
  onServerValueChange,
  redrawKey,
}: EditableBlockProps) {
  const labelId = useId();
  const hostRef = useRef<HTMLDivElement>(null);
  const editable = block.editable && !readOnly;
  const placeholder = showsPlaceholder(block, readOnly);
  // A marker ("[Reasons: nothing dictated yet]") is not the judge's words: it is the textbox's
  // placeholder, and the textbox starts empty.
  const shown = placeholder ? [] : block.paragraphs;
  const serverTexts = shown.map((paragraph) => paragraph.text);
  const renderKey = JSON.stringify(shown);
  const [empty, setEmpty] = useState(shown.length === 0);

  const latest = useRef({ onParagraphs, onServerValueChange });
  latest.current = { onParagraphs, onServerValueChange };
  // The words last drawn from the server (or known to equal the DOM): the DOM differs from them
  // only when the judge has edited the block.
  const based = useRef<string[] | null>(null);
  // The server's block that was not drawn because the judge's own words were in the way.
  const skipped = useRef<{
    shown: typeof shown;
    texts: string[];
  } | null>(null);

  const draw = (host: HTMLElement) => {
    renderParagraphs(host, shown);
    based.current = serverTexts;
    skipped.current = null;
  };

  // Draw the block into the textbox: the first time, and afterwards only when it is safe.
  // A block that is read only, or that the judge has not changed, is always drawn again (a new
  // version, an issued decision, a restore: `onServerValueChange` is only for real local words).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` and `serverTexts` follow `renderKey`
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (based.current === null) {
      draw(host);
      setEmpty(readParagraphs(host).length === 0);
      return;
    }
    const active = host.ownerDocument.activeElement;
    const focused = active === host || host.contains(active);
    const local = readParagraphs(host);
    if (sameParagraphs(local, serverTexts)) {
      // The same words: never touch the focused block (the caret, the undo stack). Unfocused, draw
      // it again so that the labels and marks the server now has show.
      if (focused) {
        based.current = serverTexts;
        skipped.current = null;
      } else {
        draw(host);
      }
    } else if (editable && !sameParagraphs(local, based.current)) {
      // The judge's own words are in the box and the server's are different.
      if (latest.current.onServerValueChange) {
        latest.current.onServerValueChange(serverTexts);
      } else if (!focused) {
        draw(host);
      } else {
        skipped.current = { shown, texts: serverTexts };
      }
    } else if (focused) {
      // The judge is in the box (nothing typed yet) and the server's words changed, as they do on
      // each save of Notes while dictating: they are drawn now, and the caret stays where it was.
      const caret = caretIn(host);
      draw(host);
      if (caret) putCaret(host, caret);
    } else {
      draw(host);
    }
    setEmpty(readParagraphs(host).length === 0);
  }, [renderKey]);

  // The owner has chosen the server's words over the judge's: draw them whatever is typed.
  const redrawSeen = useRef(redrawKey);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new `redrawKey` draws
  useLayoutEffect(() => {
    if (redrawSeen.current === redrawKey) return;
    redrawSeen.current = redrawKey;
    const host = hostRef.current;
    if (!host) return;
    draw(host);
    setEmpty(readParagraphs(host).length === 0);
  }, [redrawKey]);

  const report = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    const paragraphs = readParagraphs(host);
    setEmpty(paragraphs.length === 0);
    latest.current.onParagraphs?.(paragraphs);
  }, []);

  // `beforeinput` is not React's `onBeforeInput` (that one is a text-input polyfill), so it is a
  // native listener. Bold, italic, underline, lists and links are refused: Ctrl+B and Ctrl+I do nothing.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const refuse = (event: Event) => {
      if (isFormattingInput((event as InputEvent).inputType ?? "")) {
        event.preventDefault();
      }
    };
    // Dragging the box's own text out would move rich content; cut and paste do the same in plain text.
    const noDrag = (event: Event) => event.preventDefault();
    host.addEventListener("beforeinput", refuse);
    host.addEventListener("dragstart", noDrag);
    return () => {
      host.removeEventListener("beforeinput", refuse);
      host.removeEventListener("dragstart", noDrag);
    };
  }, []);

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (!editable) return;
    // Whatever is on the clipboard, only its plain text goes in (a paste from Word brings no styles).
    event.preventDefault();
    const text = plainTextOf(event.clipboardData);
    if (text) insertPlainText(event.currentTarget, text, "insertFromPaste");
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!editable) return;
    event.preventDefault();
    const text = plainTextOf(event.dataTransfer);
    if (!text) return;
    const host = event.currentTarget;
    const selection = host.ownerDocument.defaultView?.getSelection();
    const before =
      selection && selection.rangeCount > 0
        ? selection.getRangeAt(0).cloneRange()
        : null;
    // Where the text was dropped, else where the caret was, else the end.
    const point = pointRange(event);
    const target = point ?? before;
    host.focus();
    if (target && host.contains(target.startContainer)) {
      selection?.removeAllRanges();
      selection?.addRange(target);
    }
    insertPlainText(host, text, "insertFromDrop");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!editable) return;
    // Backspace and Delete are joined by hand at a paragraph's edge whatever modifier is held: Shift,
    // Ctrl (word delete) and Alt would otherwise let the browser take the label with them. Away from
    // the edge the browser does what it does.
    const host = event.currentTarget;
    if (event.key === "Backspace") {
      // A paragraph with a label: the browser would delete the label, so the join is done here.
      const para = atParagraphStart(host);
      if (para && hasLabel(para)) {
        event.preventDefault();
        const previous = para.previousElementSibling;
        if (previous instanceof HTMLElement) {
          joinParagraphs(host, previous, para);
          report();
        }
      }
    } else if (event.key === "Delete") {
      const para = atParagraphEnd(host);
      const next = para?.nextElementSibling;
      if (para && next instanceof HTMLElement && hasLabel(next)) {
        event.preventDefault();
        joinParagraphs(host, para, next);
        report();
      }
    }
  };

  const onBlur = () => {
    report();
    // The server's words came while the judge was typing and there was no owner to decide. If the
    // judge has since put the box back as it was, it can take them now; their own words are never
    // overwritten here (the owner keeps them through `onParagraphs`; conflicts are decision-17's).
    const host = hostRef.current;
    const pending = skipped.current;
    if (host && pending && based.current) {
      const local = readParagraphs(host);
      if (sameParagraphs(local, based.current)) {
        renderParagraphs(host, pending.shown);
        based.current = pending.texts;
        skipped.current = null;
        setEmpty(readParagraphs(host).length === 0);
      } else if (sameParagraphs(local, pending.texts)) {
        based.current = pending.texts;
        skipped.current = null;
      }
    }
  };

  const onFocus = () => {
    // Enter makes a `<div>` paragraph in every browser we support; say so where it is a setting.
    try {
      document.execCommand?.("defaultParagraphSeparator", false, "div");
    } catch {
      // Not supported: the default is the same.
    }
  };

  const placeholderText = block.paragraphs
    .map((paragraph) => paragraph.text)
    .join(" ");

  return (
    <div
      role="group"
      aria-labelledby={labelledBy ?? labelId}
      aria-describedby={describedBy}
      className="decision-blk"
      data-slot="decision-block"
      data-tag={block.tag}
      data-kind={block.kind}
      data-state={placeholder && !empty ? "filled" : block.state}
      data-edited={block.edited ? "true" : undefined}
      data-source={block.source.kind}
      data-highlight={highlight ? "true" : undefined}
      style={align ? { textAlign: align } : undefined}
    >
      {source}
      {labelledBy ? null : (
        <span id={labelId} className="sr-only" aria-hidden="true">
          {blockName(block)}
        </span>
      )}
      <div
        ref={hostRef}
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelledBy ?? labelId}
        aria-describedby={describedBy}
        aria-readonly={editable ? undefined : "true"}
        aria-placeholder={placeholder ? placeholderText : undefined}
        contentEditable={editable}
        suppressContentEditableWarning
        spellCheck={editable}
        lang="en-GB"
        className="decision-textbox"
        data-slot="decision-textbox"
        data-placeholder={placeholder ? placeholderText : undefined}
        data-empty={placeholder && empty ? "true" : undefined}
        onInput={editable ? report : undefined}
        onBlur={editable ? onBlur : undefined}
        onFocus={editable ? onFocus : undefined}
        onPaste={onPaste}
        onDrop={onDrop}
        onKeyDown={onKeyDown}
      />
      {block.edited ? <span className="sr-only">Edited</span> : null}
      {chip}
    </div>
  );
}

/** Where the caret is in the box: which paragraph, and how many characters into it. */
interface Caret {
  paragraph: number;
  offset: number;
}

function caretIn(host: HTMLElement): Caret | null {
  const selection = host.ownerDocument.getSelection();
  const node = selection?.anchorNode;
  if (!selection || !node || !host.contains(node)) return null;
  const paragraphs = Array.from(host.children);
  const index = paragraphs.findIndex((p) => p.contains(node));
  if (index < 0) return null;
  const range = host.ownerDocument.createRange();
  range.selectNodeContents(paragraphs[index]);
  range.setEnd(node, selection.anchorOffset);
  return { paragraph: index, offset: range.toString().length };
}

/**
 * Put the caret back at the same paragraph and offset (as near as the new words allow). A list
 * label's text counts in the offset, but the caret only goes into the judge's words: never into
 * the label, so a caret at the start of the words stays there.
 */
function putCaret(host: HTMLElement, caret: Caret): void {
  const paragraphs = Array.from(host.children);
  if (paragraphs.length === 0) return;
  const paragraph =
    paragraphs[Math.min(caret.paragraph, paragraphs.length - 1)];
  const walker = host.ownerDocument.createTreeWalker(
    paragraph,
    NodeFilter.SHOW_TEXT
  );
  const labelOf = (text: Text) => {
    const label = text.parentElement?.closest('[contenteditable="false"]');
    return label && paragraph.contains(label) ? label : null;
  };
  let label: Element | null = null;
  let left = caret.offset;
  let node = walker.nextNode() as Text | null;
  let last: Text | null = null;
  while (node) {
    const own = labelOf(node);
    if (own) {
      left = Math.max(0, left - node.data.length);
      label = own;
    } else {
      if (left <= node.data.length) break;
      left -= node.data.length;
      last = node;
    }
    node = walker.nextNode() as Text | null;
  }
  const range = host.ownerDocument.createRange();
  if (node) range.setStart(node, left);
  else if (last) range.setStart(last, last.data.length);
  else if (label) range.setStartAfter(label);
  else range.setStart(paragraph, 0);
  range.collapse(true);
  const selection = host.ownerDocument.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

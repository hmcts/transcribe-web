import { type CSSProperties, type ReactNode, useId } from "react";
import {
  EditableBlock,
  showsPlaceholder,
} from "@/components/workspace/decision/editable-block";
import { usePlaceholderChip } from "@/components/workspace/decision/gap-chip";
import { chipKindOf } from "@/lib/decision/checklist";
import type { Block, Paragraph } from "@/lib/decision/types";

// DIAAT-539: one box of the template on the page. A box with words (or a marker the judge can fill)
// is an `EditableBlock` (`decision-16`): a group holding one textbox, editable or read only. The source
// label (`decision-12`) and a gap's chip (`decision-13`) come in through the slots, always beside the
// textbox and never inside it (DA-18). A required question with nothing answered is not a textbox: it
// shows the button that adds the answer in place of its marker (`gap-chip.tsx`); a box with nothing to
// print and nothing to ask is the muted chip (`EmptyChip`).

/** What a box says about itself when it prints nothing: screen only, never in the file (DA-17). */
export function emptyChipText(block: Block): string {
  return block.depends_on
    ? `${block.label}: filled when “${block.depends_on}” is answered`
    : block.label;
}

/**
 * The muted chip of a box that prints nothing and needs nothing: not focusable (DA-17). An optional
 * question says so in hidden text ("<label>, optional, not answered"); a box BenchNotes fills says
 * what it waits for.
 */
export function EmptyChip({ block }: { block: Block }) {
  const optionalQuestion = chipKindOf(block, undefined) === "optional";
  return (
    <span
      className="decision-chip"
      data-state={block.state}
      data-tag={block.tag}
    >
      {emptyChipText(block)}
      <span className="sr-only">
        {optionalQuestion
          ? ", optional, not answered"
          : ", optional, nothing to print yet"}
      </span>
    </span>
  );
}

/** One printed paragraph: its label ("(a)", a bullet), then its text or its runs. */
export function ParagraphContent({ paragraph }: { paragraph: Paragraph }) {
  const runs = paragraph.runs?.filter((run) => run.text !== "");
  return (
    <>
      {/* The space is text, not a margin, so a copy of the paragraph and a screen reader keep it. */}
      {paragraph.label ? <span>{`${paragraph.label} `}</span> : null}
      {runs && runs.length > 0
        ? runs.map((run, at) => (
            <span
              key={at}
              style={{
                ...(run.bold ? { fontWeight: 700 } : null),
                ...(run.italic ? { fontStyle: "italic" } : null),
              }}
            >
              {run.text}
            </span>
          ))
        : paragraph.text}
    </>
  );
}

export interface DocumentBlockProps {
  block: Block;
  align?: CSSProperties["textAlign"];
  /** An issued decision or an older version: every block is a read-only textbox. */
  readOnly?: boolean;
  /**
   * The margin label of `decision-12`. Given as a function it gets the id the block's
   * `aria-describedby` points at, so the label's hidden sentence is the block's description (DA-18).
   */
  source?: ReactNode | ((id: string) => ReactNode);
  /** "Show answers from Details" is on and this block is one (`decision-12`): marked on screen. */
  highlight?: boolean;
  /** What a later unit puts after the text (the chip of a gap is drawn by the block itself). */
  chip?: ReactNode;
  /** The id of the element that names the block, when `decision-12` draws one. */
  labelledBy?: string;
  /** The id of the block's source sentence (DA-18). */
  describedBy?: string;
  onParagraphs?: (paragraphs: string[]) => void;
  onServerValueChange?: (serverParagraphs: string[]) => void;
  /** Draw the server's words again (`decision-17`, "Use the latest"). */
  redrawKey?: number;
}

/**
 * A whole-box node: the block's paragraphs in one textbox. A box with nothing to print shows its
 * muted chip instead, which is on screen only.
 */
export function DocumentBlock({
  block,
  align,
  readOnly = false,
  source,
  highlight,
  chip,
  labelledBy,
  describedBy,
  onParagraphs,
  onServerValueChange,
  redrawKey,
}: DocumentBlockProps) {
  const sourceId = useId();
  const label = typeof source === "function" ? source(sourceId) : source;
  const describedByEff =
    describedBy ?? (typeof source === "function" ? sourceId : undefined);
  const placeholder = usePlaceholderChip(block);
  const typable = showsPlaceholder(block, readOnly);
  if (placeholder && !typable) {
    // A required question nobody answered: the button that adds the answer stands where the marker is.
    return (
      <div
        className="decision-blk"
        data-slot="decision-block"
        data-tag={block.tag}
        data-kind={block.kind}
        data-state={block.state}
        data-source={block.source.kind}
        aria-describedby={describedByEff}
        style={align ? { textAlign: align } : undefined}
      >
        {label}
        <p>{placeholder}</p>
        {chip}
      </div>
    );
  }
  if (block.paragraphs.length === 0 && !typable) {
    return (
      <div
        className="decision-blk"
        data-slot="decision-block"
        data-tag={block.tag}
        data-kind={block.kind}
        data-state={block.state}
        data-source={block.source.kind}
        aria-describedby={describedByEff}
        style={align ? { textAlign: align } : undefined}
      >
        {label}
        <p>
          <EmptyChip block={block} />
        </p>
        {chip}
      </div>
    );
  }
  return (
    <EditableBlock
      block={block}
      readOnly={readOnly}
      align={align}
      source={label}
      chip={
        placeholder || chip ? (
          <>
            {placeholder}
            {chip}
          </>
        ) : undefined
      }
      highlight={highlight}
      labelledBy={labelledBy}
      describedBy={describedByEff}
      onParagraphs={onParagraphs}
      onServerValueChange={onServerValueChange}
      redrawKey={redrawKey}
    />
  );
}

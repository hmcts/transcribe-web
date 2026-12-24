import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
} from "react";
import {
  DocumentBlock,
  EmptyChip,
  ParagraphContent,
} from "@/components/workspace/decision/document-block";
import {
  GapChipsProvider,
  usePlaceholderChip,
} from "@/components/workspace/decision/gap-chip";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  UNSUPPORTED_PART_MESSAGE,
  UNSUPPORTED_PART_TEXT,
} from "@/lib/decision/display";
import {
  fromDetailsSuffix,
  inlineTitle,
  isDetailsAnswer,
  sourceSentence,
} from "@/lib/decision/sources";
import type {
  Block,
  DecisionDocument,
  LayoutNode,
  LayoutRun,
} from "@/lib/decision/types";

// DIAAT-539 AC 1.1.1 (looks like the Word file: text, headings, order, tables and boxes; fonts and page
// width may differ, the download stays authoritative) and DA-2 (the document is a model, drawn here:
// nothing the template or the judge wrote is ever put in the page as markup).

/** What later units add to a block: the margin label (`decision-12`). A gap's chip is drawn by the block itself. */
export type BlockExtras = (block: Block) =>
  | {
      source?: ReactNode | ((id: string) => ReactNode);
      chip?: ReactNode;
      /** The id of the element that names the block (its margin label); the block's own label is used when absent. */
      labelledBy?: string;
      /** The id of the block's source sentence (DA-18). */
      describedBy?: string;
      /** Bumped to draw the server's words into the block again (`decision-17`). */
      redrawKey?: number;
    }
  | undefined;

/** "Show answers from Details" (`decision-12`): read by every box, so it is not threaded through. */
const ShowAnswers = createContext(false);

/** How the blocks are edited: read only (issued, an old version) and what happens to the words. */
export interface BlockEditing {
  readOnly: boolean;
  /** A block's paragraphs, on input and on blur (`decision-17` saves them). */
  onParagraphs?: (tag: string, paragraphs: string[]) => void;
  /** The server's words for a block changed under a local edit (`decision-17` decides). */
  onServerValueChange?: (tag: string, paragraphs: string[]) => void;
}

type Blocks = DecisionDocument["blocks"];

const isBox = (run: LayoutRun): run is { box: string } => "box" in run;

/** The one box a paragraph holds and nothing else (a space does not count): a whole-box node. */
function wholeBox(node: LayoutNode): string | null {
  const parts = node.runs.filter((run) => isBox(run) || run.text.trim() !== "");
  return parts.length === 1 && isBox(parts[0]) ? parts[0].box : null;
}

const alignOf = (node: LayoutNode): CSSProperties["textAlign"] | undefined =>
  node.align === "left" ? undefined : node.align;

function Marked({
  bold,
  italic,
  underline,
  children,
}: {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  children: ReactNode;
}) {
  let out = children;
  if (underline) out = <u>{out}</u>;
  if (italic) out = <em>{out}</em>;
  if (bold) out = <strong>{out}</strong>;
  return <>{out}</>;
}

/** What an inline box prints: its paragraphs, one under another. */
function InlineBlock({ block }: { block: Block }) {
  const showAnswers = useContext(ShowAnswers);
  const placeholder = usePlaceholderChip(block);
  if (placeholder) return <>{placeholder}</>;
  if (block.paragraphs.length === 0) return <EmptyChip block={block} />;
  // An answer from Details is marked while "Show answers" is on: a tint and an underline (the
  // underline is the cue that is not colour, S-5.2) and hidden words for assistive technology. A box
  // BenchNotes derived (`bn`) or dictated is never marked: it did not come from a question.
  const marked = showAnswers && isDetailsAnswer(block);
  return (
    <span
      className={
        block.source.kind === "benchnotes" ? "decision-fv bn" : "decision-fv"
      }
      title={inlineTitle(block)}
      data-tag={block.tag}
      data-kind={block.kind}
      data-state={block.state}
      data-source={block.source.kind}
      data-highlight={marked ? "true" : undefined}
    >
      {block.paragraphs.map((paragraph, at) => (
        <span key={at}>
          {at > 0 ? <br /> : null}
          <Marked
            bold={paragraph.bold}
            italic={paragraph.italic}
            underline={paragraph.underline}
          >
            <ParagraphContent paragraph={paragraph} />
          </Marked>
        </span>
      ))}
      {/* Where the words came from, for those who cannot see the margin label or the tooltip (DA-18,
          AC 2.1.4). While the answer is marked, its suffix already says it came from Details, so the
          two are not read one after the other. The space keeps it from running into the words. */}
      <span className="sr-only">
        {marked ? fromDetailsSuffix(block) : ` ${sourceSentence(block)}`}
      </span>
    </span>
  );
}

function Runs({ runs, blocks }: { runs: LayoutRun[]; blocks: Blocks }) {
  return (
    <>
      {runs.map((run, at) => {
        if (isBox(run)) {
          const block = Object.hasOwn(blocks, run.box)
            ? blocks[run.box]
            : undefined;
          // A box the preview has no block for prints nothing, as it would in the file.
          return block ? <InlineBlock key={at} block={block} /> : null;
        }
        return (
          <Marked
            key={at}
            bold={run.bold}
            italic={run.italic}
            underline={run.underline}
          >
            {run.text}
          </Marked>
        );
      })}
    </>
  );
}

function listIndent(node: LayoutNode): CSSProperties | undefined {
  return node.list
    ? { marginLeft: `${(node.list.level + 1) * 1.5}rem` }
    : undefined;
}

function Node({
  node,
  blocks,
  extras,
  editing,
}: {
  node: LayoutNode;
  blocks: Blocks;
  extras?: BlockExtras;
  editing: BlockEditing;
}) {
  const align = alignOf(node);
  switch (node.kind) {
    case "heading":
      // Whatever its level in Word, it is an h3: the page's h1 is the workspace's, and the tab's
      // own h2 is above the document.
      return (
        <h3 style={{ textAlign: align }}>
          <Runs runs={node.runs} blocks={blocks} />
        </h3>
      );
    case "notice":
      return (
        <p role="note" className="decision-notice">
          <Runs runs={node.runs} blocks={blocks} />
        </p>
      );
    case "unsupported":
      return (
        <p className="decision-unsupported">
          <span title={UNSUPPORTED_PART_MESSAGE}>{UNSUPPORTED_PART_TEXT}</span>{" "}
          {UNSUPPORTED_PART_MESSAGE}
        </p>
      );
    case "table":
      return (
        <TableNode
          node={node}
          blocks={blocks}
          extras={extras}
          editing={editing}
        />
      );
    case "paragraph": {
      const box = wholeBox(node);
      const block =
        box !== null && Object.hasOwn(blocks, box) ? blocks[box] : undefined;
      if (box !== null) {
        if (!block) return null;
        return (
          <WholeBox
            block={block}
            align={align}
            more={extras?.(block)}
            editing={editing}
          />
        );
      }
      if (node.runs.length === 0) {
        // An empty line of the template keeps its space and says nothing.
        return <p aria-hidden="true">{" "}</p>;
      }
      return (
        <p style={{ textAlign: align, ...listIndent(node) }}>
          <Runs runs={node.runs} blocks={blocks} />
        </p>
      );
    }
  }
}

function WholeBox({
  block,
  align,
  more,
  editing,
}: {
  block: Block;
  align?: CSSProperties["textAlign"];
  more: ReturnType<BlockExtras>;
  editing: BlockEditing;
}) {
  const showAnswers = useContext(ShowAnswers);
  return (
    <DocumentBlock
      block={block}
      align={align}
      readOnly={editing.readOnly}
      source={more?.source}
      chip={more?.chip}
      labelledBy={more?.labelledBy}
      describedBy={more?.describedBy}
      redrawKey={more?.redrawKey}
      highlight={showAnswers && isDetailsAnswer(block)}
      onParagraphs={
        editing.onParagraphs
          ? (paragraphs) => editing.onParagraphs?.(block.tag, paragraphs)
          : undefined
      }
      onServerValueChange={
        editing.onServerValueChange
          ? (paragraphs) => editing.onServerValueChange?.(block.tag, paragraphs)
          : undefined
      }
    />
  );
}

function TableNode({
  node,
  blocks,
  extras,
  editing,
}: {
  node: LayoutNode;
  blocks: Blocks;
  extras?: BlockExtras;
  editing: BlockEditing;
}) {
  const rows = node.rows ?? [];
  const headerRows = node.header_rows ?? 0;
  const cell = (cellNodes: LayoutNode[]) =>
    cellNodes.map((child) => (
      <Node
        key={child.id}
        node={child}
        blocks={blocks}
        extras={extras}
        editing={editing}
      />
    ));
  const rowKey = (cells: LayoutNode[][]) =>
    cells
      .flat()
      .map((child) => child.id)
      .join("|");
  // A template's table has no title, so no caption is invented. With no header row it is there only
  // to lay the boxes out, and says so to assistive technology.
  return (
    <table role={headerRows > 0 ? undefined : "presentation"}>
      {headerRows > 0 ? (
        <thead>
          {rows.slice(0, headerRows).map((cells, row) => (
            <tr key={rowKey(cells) || row}>
              {cells.map((cellNodes, col) => (
                <th key={col} scope="col">
                  {cell(cellNodes)}
                </th>
              ))}
            </tr>
          ))}
        </thead>
      ) : null}
      <tbody>
        {rows.slice(headerRows).map((cells, row) => (
          <tr key={rowKey(cells) || row}>
            {cells.map((cellNodes, col) => (
              <td key={col}>{cell(cellNodes)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The decision as a page of the template (AC 1.1.1): the layout nodes in order, each box filled by its
 * block. The sheet is `article` named "<template name> document".
 */
export function DocumentView({
  document: doc,
  blockExtras,
  showAnswers = false,
  readOnly,
  onBlockParagraphs,
  onBlockServerValueChange,
}: {
  document: DecisionDocument;
  blockExtras?: BlockExtras;
  /** Mark the answers that came from Details (view only; `decision-12`). */
  showAnswers?: boolean;
  /** Forces read only; an issued decision and an older version (`view`) are read only anyway. */
  readOnly?: boolean;
  onBlockParagraphs?: BlockEditing["onParagraphs"];
  onBlockServerValueChange?: BlockEditing["onServerValueChange"];
}) {
  // `/hearing/current` has no id of its own to give: the same address the workspace uses for it.
  const hearingId = useWorkspace()?.hearingId ?? "current";
  const editing: BlockEditing = {
    readOnly: readOnly || doc.state === "issued" || doc.view !== undefined,
    onParagraphs: onBlockParagraphs,
    onServerValueChange: onBlockServerValueChange,
  };
  return (
    <div className="decision-docwrap" data-slot="decision-document">
      <ShowAnswers.Provider value={showAnswers}>
        <article
          aria-label={`${doc.template.name} document`}
          className="decision-doc"
        >
          <GapChipsProvider
            gaps={doc.gaps}
            hearingId={hearingId}
            readOnly={doc.state === "issued" || doc.view !== undefined}
          >
            {doc.layout.map((node) => (
              <Node
                key={node.id}
                node={node}
                blocks={doc.blocks}
                extras={blockExtras}
                editing={editing}
              />
            ))}
          </GapChipsProvider>
        </article>
      </ShowAnswers.Provider>
    </div>
  );
}

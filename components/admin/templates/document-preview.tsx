import type React from "react";
import {
  type BlockGroup,
  groupBlocks,
  WRITTEN_LABEL,
} from "@/lib/template-preview";
import type { PreviewBlock } from "@/lib/templates-api";
import { cn } from "@/lib/utils";

/**
 * The document a judge would get, drawn on screen from the blocks the API read back from the
 * filled Word file (DIAAT-563 T-9, D10, S-6.8). It is an approximation: the Word file the page
 * offers to download is the document. A serif page on a grey desk, like the prototype's
 * `.docwrap` and `.doc`.
 *
 * Dictated sections are a bordered block that starts "Dictated: {label}", so a placeholder is
 * never told by its colour alone. The pane is `aria-live="off"`: a screen reader user reads the
 * document when they choose to, with no chatter while they type in the form. It is a focusable
 * region so a long or wide document can be scrolled from the keyboard.
 */

const HEADING_TAGS = ["h3", "h4", "h5", "h6"] as const;

function Runs({ block }: { block: PreviewBlock }) {
  if (!block.runs || block.runs.length === 0) return <>{block.text}</>;
  return (
    <>
      {block.runs.map((run, index) => {
        let node: React.ReactNode = run.text;
        if (run.underline) node = <u>{node}</u>;
        if (run.italic) node = <em>{node}</em>;
        if (run.bold) node = <strong>{node}</strong>;
        // A document's runs have no identity of their own; they never reorder.
        return <span key={index}>{node}</span>;
      })}
    </>
  );
}

function Dictated({ block, label }: { block: PreviewBlock; label: string }) {
  return (
    <div
      data-dictated={block.tag ?? ""}
      className="my-3 rounded border-2 border-dashed border-[color:var(--bn-border-strong,hsl(var(--border)))] px-3 py-2"
    >
      <p className="m-0 font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Dictated: {label}
      </p>
      <p className="m-0 whitespace-pre-wrap italic text-muted-foreground">
        {block.text}
      </p>
    </div>
  );
}

function Group({
  group,
  labelOf,
}: {
  group: BlockGroup;
  labelOf: (tag: string | undefined) => string;
}) {
  if (group.type === "list") {
    return (
      <ul className="my-2 space-y-1 pl-0">
        {group.items.map((item, index) => (
          <li
            key={index}
            style={{ marginLeft: `${(item.level ?? 0) * 24 + 20}px` }}
            className={cn(
              "whitespace-pre-wrap",
              // A written list carries its own label ("•", "(a)"); a Word list has none.
              WRITTEN_LABEL.test(item.text) ? "-ml-5 list-none" : "list-disc"
            )}
          >
            <Runs block={item} />
          </li>
        ))}
      </ul>
    );
  }
  if (group.type === "table") {
    return (
      <div className="my-3 overflow-x-auto">
        <table
          className="w-full border-collapse text-[0.95em]"
          aria-label="Table in the document"
        >
          <tbody>
            {group.rows.map((row, index) => (
              <tr key={index}>
                {(row.cells ?? [row.text]).map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="border border-[color:var(--bn-border-strong,hsl(var(--border)))] px-2 py-1 align-top whitespace-pre-wrap"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const { block } = group;
  if (block.dictated) {
    return <Dictated block={block} label={labelOf(block.tag)} />;
  }
  if (block.kind === "heading") {
    const Heading =
      HEADING_TAGS[Math.min(Math.max((block.level ?? 1) - 1, 0), 3)];
    return (
      <Heading className="mb-2 mt-6 text-base font-bold">
        <Runs block={block} />
      </Heading>
    );
  }
  return (
    <p className="mb-3 mt-0 whitespace-pre-wrap">
      <Runs block={block} />
    </p>
  );
}

export function DocumentPreview({
  blocks,
  truncated = false,
  labelOf,
}: {
  blocks: readonly PreviewBlock[];
  truncated?: boolean;
  /** The title of the dictation section with this tag. */
  labelOf: (tag: string | undefined) => string;
}) {
  const groups = groupBlocks(blocks);
  return (
    <div
      role="group"
      aria-label="Document preview"
      aria-live="off"
      // Scrollable by keyboard (a wide table, a long document).
      tabIndex={0}
      data-slot="document-preview"
      className="rounded-[var(--bn-r-lg,0.75rem)] border bg-[color:var(--bn-surface-2,hsl(var(--muted)))] p-2 sm:p-4"
    >
      <div
        className="mx-auto max-w-[760px] rounded bg-[color:var(--bn-paper,hsl(var(--background)))] px-5 py-8 text-sm leading-[1.7] text-foreground shadow-sm sm:px-10 sm:py-10"
        style={{
          fontFamily:
            'var(--bn-font-doc, Charter, Georgia, "Times New Roman", serif)',
        }}
      >
        {groups.length === 0 ? (
          <p className="m-0 text-muted-foreground">
            The document has no text yet.
          </p>
        ) : (
          groups.map((group, index) => (
            <Group key={index} group={group} labelOf={labelOf} />
          ))
        )}
        {truncated ? (
          <p className="mt-4 font-sans text-xs text-muted-foreground">
            The preview is shortened. Download the preview for the whole
            document.
          </p>
        ) : null}
      </div>
    </div>
  );
}

import { editedSuffix } from "@/components/workspace/decision/editable-block";
import {
  sourceColor,
  sourceHeading,
  sourceSentence,
} from "@/lib/decision/sources";
import type { Block } from "@/lib/decision/types";
import { cn } from "@/lib/utils";

// DIAAT-540: where a box came from, for everyone (DA-18). Two parts:
//  - a visually hidden sentence, which a block's `aria-describedby` points at, and which is in the page
//    for a screen reader, a copy and a find;
//  - the label: a bold line, a sub line and a bar, drawn in the margin (P:396-398) and, when the
//    document's own column is narrower than 900 px, as a caption above the block with the colour as a
//    small swatch next to its words (`app/globals.css`, a container query). It is screen only: it is
//    `aria-hidden` (the sentence says the same), hidden when printed, and never in the Word file.

export function SourceLabel({ block, id }: { block: Block; id: string }) {
  const { heading, sub } = sourceHeading(block);
  const color = sourceColor(block);
  return (
    <>
      <span id={id} className="sr-only" data-slot="decision-source-sentence">
        {sourceSentence(block)}
      </span>
      <span
        className="decision-src"
        aria-hidden="true"
        data-slot="decision-source-label"
        data-kind={block.source.kind}
      >
        <b>{heading}</b>
        {sub || block.edited ? (
          <span className="decision-src-sub">
            {sub ? sub + editedSuffix(block) : "Edited"}
          </span>
        ) : null}
        <span
          className={cn("decision-src-bar", color.className)}
          data-color={color.variable}
        />
      </span>
    </>
  );
}

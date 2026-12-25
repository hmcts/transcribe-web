import type { ReactNode } from "react";
import {
  type MarkPiece,
  marksWithin,
  type SectionMarks,
} from "@/lib/recording/transcript-search";
import { cn } from "@/lib/recording/utils";

// A match drawn in parts is rounded and outlined only at its ends, so it reads
// as one.
//
// In the hearing workspace (DIAAT-557, S-3.5) every match also gets a thick underline, so the
// highlight is not colour alone. It is scoped to the Transcript tab's root, so the legacy hearing
// page draws exactly what it always did.
//
// The four classes below are written out as whole strings on purpose. Tailwind finds classes by
// scanning the source for complete literals, so building them with a template string would
// generate no CSS and the underline would never be drawn.

export function markClassName({
  current,
  opens,
  closes,
}: Pick<MarkPiece, "current" | "opens" | "closes">): string {
  return cn(
    "text-foreground",
    opens && closes && "rounded-sm",
    opens && !closes && "rounded-l-sm",
    closes && !opens && "rounded-r-sm",
    current
      ? "bg-yellow-400 ring-2 ring-foreground dark:bg-yellow-300 dark:text-background"
      : "bg-yellow-200 dark:bg-yellow-400/30",
    current && opens && !closes && "[clip-path:inset(-3px_0_-3px_-3px)]",
    current && closes && !opens && "[clip-path:inset(-3px_-3px_-3px_0)]",
    current && !opens && !closes && "[clip-path:inset(-3px_0)]",
    "[[data-slot=transcript-tab]_&]:underline",
    "[[data-slot=transcript-tab]_&]:decoration-foreground",
    "[[data-slot=transcript-tab]_&]:decoration-2",
    "[[data-slot=transcript-tab]_&]:underline-offset-2"
  );
}

interface MarkedTextProps {
  text: string;
  // Where the text starts in its section's text as drawn.
  at: number;
  marks: SectionMarks;
}

export function MarkedText({ text, at, marks }: MarkedTextProps) {
  const within = marksWithin(marks, at, text.length);
  if (within.length === 0) return text;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const piece of within) {
    if (piece.from > cursor) parts.push(text.slice(cursor, piece.from));
    parts.push(
      <mark
        key={piece.from}
        data-search-current={piece.current ? "" : undefined}
        className={markClassName(piece)}
      >
        {text.slice(piece.from, piece.to)}
      </mark>
    );
    cursor = piece.to;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

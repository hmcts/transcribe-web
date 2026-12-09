import type { ReactNode } from "react";
import {
  type MarkPiece,
  marksWithin,
  type SectionMarks,
} from "@/lib/recording/transcript-search";
import { cn } from "@/lib/recording/utils";

/**
 * How a match, or the part of one, is marked: yellow, the current one stronger
 * and outlined (DIAAT-462). A match drawn in parts is rounded and outlined only
 * at its ends, so it reads as one.
 */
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
    current && !opens && !closes && "[clip-path:inset(-3px_0)]"
  );
}

interface MarkedTextProps {
  text: string;
  // Where the text starts in its section's text as drawn.
  at: number;
  marks: SectionMarks;
}

/** Text with the search's matches marked in it (DIAAT-462). */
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

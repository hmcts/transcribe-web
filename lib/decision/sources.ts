import { SECTION_COLORS } from "@/components/audio/dictation/types";
import type { Block } from "@/lib/decision/types";

// DIAAT-540, DIAAT-541: where each box of the decision came from, in words and in colour. The margin
// label (`source-label.tsx`), the sentence a screen reader gets (DA-18) and the inline marking of an
// answer from Details all read these, so the three never disagree.

/** "Your notes", "Details" or "BenchNotes" (D19), and the line under it. */
export function sourceHeading(block: Block): { heading: string; sub: string } {
  const text = block.source.text.trim();
  switch (block.source.kind) {
    case "notes":
      return { heading: "Your notes", sub: text || block.label };
    case "details":
      return { heading: "Details", sub: text || block.label };
    case "benchnotes":
      return { heading: "BenchNotes", sub: text };
  }
}

const withStop = (text: string): string =>
  /[.!?]$/.test(text) ? text : `${text}.`;

/**
 * The sentence for assistive technology (DIAAT-540 AC 2.1.4): "From your notes: <section>.",
 * "From Details: <question>.", "Filled in by BenchNotes: <how>.". The margin label is screen only, so
 * this is the source for everyone who cannot see it. The words after the colon are the API's.
 */
export function sourceSentence(block: Block): string {
  const { sub } = sourceHeading(block);
  switch (block.source.kind) {
    case "notes":
      return withStop(`From your notes: ${sub}`);
    case "details":
      return withStop(`From Details: ${sub}`);
    case "benchnotes":
      return sub
        ? withStop(`Filled in by BenchNotes: ${sub}`)
        : "Filled in by BenchNotes.";
  }
}

export interface SourceColor {
  /** Notes: one of `SECTION_COLORS` (Tailwind classes, shared with the Notes section list). */
  className?: string;
  /** Details and BenchNotes: the token the bar is drawn with (`var(--accent)`, `var(--text-3)`). */
  variable?: "accent" | "text-3";
}

/**
 * The bar's colour. A notes box takes its section's colour by `section_index`, counted round the
 * six colours, so with more sections than colours they repeat (the label's text still names the
 * section, so the colour is never the only cue, AC-X11). A negative or missing index is the first.
 */
export function sourceColor(block: Block): SourceColor {
  switch (block.source.kind) {
    case "notes": {
      const count = SECTION_COLORS.length;
      const raw = block.source.section_index;
      const index = Number.isInteger(raw) ? (raw as number) : 0;
      return { className: SECTION_COLORS[((index % count) + count) % count] };
    }
    case "details":
      return { variable: "accent" };
    case "benchnotes":
      return { variable: "text-3" };
  }
}

/**
 * An answer a judge gave in Details, once it is printed: the only boxes "Show answers from Details"
 * marks. A gap's marker, an empty box and anything BenchNotes or the notes filled in is not one.
 */
export function isDetailsAnswer(block: Block): boolean {
  return (
    block.source.kind === "details" &&
    block.state === "filled" &&
    block.paragraphs.length > 0
  );
}

/** The tooltip of an answer inside a line: "<label> — from Details" and its kin (P:2007). */
export function inlineTitle(block: Block): string {
  switch (block.source.kind) {
    case "details":
      return `${block.label} — from Details`;
    case "notes":
      return `${block.label} — from your notes`;
    case "benchnotes":
      return `${block.label} — ${sourceHeading(block).sub || "filled in by BenchNotes"}`;
  }
}

/** The hidden words added to a highlighted answer, so the marking is not only a look (S-5.2). */
export function fromDetailsSuffix(block: Block): string {
  return ` (from Details: ${block.label})`;
}

import { describe, expect, it } from "vitest";
import { SECTION_COLORS } from "@/components/audio/dictation/types";
import {
  fromDetailsSuffix,
  inlineTitle,
  isDetailsAnswer,
  sourceColor,
  sourceHeading,
  sourceSentence,
} from "@/lib/decision/sources";
import type { Block, Source } from "@/lib/decision/types";

// DIAAT-540 AC 2.1.2 to 2.1.4: what each kind of box says about where it came from.

const block = (source: Source, extra: Partial<Block> = {}): Block => ({
  tag: "T",
  label: "Box label",
  kind: "question",
  source,
  state: "filled",
  paragraphs: [{ text: "Something" }],
  editable: true,
  edited: false,
  source_changed: false,
  ...extra,
});

describe("source label, colour and sentence by kind of box", () => {
  const rows: {
    name: string;
    block: Block;
    heading: string;
    sub: string;
    color: ReturnType<typeof sourceColor>;
    sentence: string;
  }[] = [
    {
      name: "notes, first section",
      block: block({ kind: "notes", text: "Evidence", section_index: 0 }),
      heading: "Your notes",
      sub: "Evidence",
      color: { className: "bg-blue-500" },
      sentence: "From your notes: Evidence.",
    },
    {
      name: "notes, third section",
      block: block({ kind: "notes", text: "Reasons", section_index: 2 }),
      heading: "Your notes",
      sub: "Reasons",
      color: { className: "bg-emerald-500" },
      sentence: "From your notes: Reasons.",
    },
    {
      name: "details, a whole-box answer",
      block: block({ kind: "details", text: "Appellant name" }),
      heading: "Details",
      sub: "Appellant name",
      color: { variable: "accent" },
      sentence: "From Details: Appellant name.",
    },
    {
      name: "BenchNotes, written here",
      block: block({ kind: "benchnotes", text: "Written here" }),
      heading: "BenchNotes",
      sub: "Written here",
      color: { variable: "text-3" },
      sentence: "Filled in by BenchNotes: Written here.",
    },
    {
      name: "BenchNotes, from a list",
      block: block({
        kind: "benchnotes",
        text: "From “Legal issues”, as chosen in “Issues chosen”",
      }),
      heading: "BenchNotes",
      sub: "From “Legal issues”, as chosen in “Issues chosen”",
      color: { variable: "text-3" },
      sentence:
        "Filled in by BenchNotes: From “Legal issues”, as chosen in “Issues chosen”.",
    },
    {
      name: "BenchNotes, same as (the API's own full stop is not doubled)",
      block: block({ kind: "benchnotes", text: "Same as “Reasons”." }),
      heading: "BenchNotes",
      sub: "Same as “Reasons”.",
      color: { variable: "text-3" },
      sentence: "Filled in by BenchNotes: Same as “Reasons”.",
    },
    {
      name: "BenchNotes with no source sentence",
      block: block({ kind: "benchnotes", text: "" }),
      heading: "BenchNotes",
      sub: "",
      color: { variable: "text-3" },
      sentence: "Filled in by BenchNotes.",
    },
    {
      name: "notes with no section name falls back to the box's label",
      block: block({ kind: "notes", text: " ", section_index: 1 }),
      heading: "Your notes",
      sub: "Box label",
      color: { className: "bg-amber-500" },
      sentence: "From your notes: Box label.",
    },
  ];

  it.each(rows)("$name", (row) => {
    expect(sourceHeading(row.block)).toEqual({
      heading: row.heading,
      sub: row.sub,
    });
    expect(sourceColor(row.block)).toEqual(row.color);
    expect(sourceSentence(row.block)).toBe(row.sentence);
  });
});

describe("the section colour", () => {
  it("is a Tailwind class from SECTION_COLORS, the one list Notes uses", () => {
    expect(SECTION_COLORS).toHaveLength(6);
    for (let index = 0; index < SECTION_COLORS.length; index += 1) {
      expect(
        sourceColor(block({ kind: "notes", text: "S", section_index: index }))
          .className
      ).toBe(SECTION_COLORS[index]);
    }
  });

  it("repeats round the six colours when there are more sections", () => {
    const at = (index: number) =>
      sourceColor(block({ kind: "notes", text: "S", section_index: index }))
        .className;
    expect(at(6)).toBe(SECTION_COLORS[0]);
    expect(at(7)).toBe(SECTION_COLORS[1]);
    expect(at(13)).toBe(SECTION_COLORS[1]);
  });

  it("is the first colour for a missing, negative or fractional index, never undefined", () => {
    const of = (section_index?: number) =>
      sourceColor(block({ kind: "notes", text: "S", section_index })).className;
    expect(of(undefined)).toBe(SECTION_COLORS[0]);
    expect(of(Number.NaN)).toBe(SECTION_COLORS[0]);
    expect(of(1.5)).toBe(SECTION_COLORS[0]);
    expect(of(-1)).toBe(SECTION_COLORS[5]);
  });
});

describe("which answers 'Show answers from Details' marks", () => {
  it("marks a filled answer from Details and nothing else", () => {
    const details: Source = { kind: "details", text: "Q" };
    expect(isDetailsAnswer(block(details))).toBe(true);
    expect(isDetailsAnswer(block(details, { state: "gap" }))).toBe(false);
    expect(isDetailsAnswer(block(details, { state: "empty_optional" }))).toBe(
      false
    );
    expect(isDetailsAnswer(block(details, { paragraphs: [] }))).toBe(false);
    expect(isDetailsAnswer(block({ kind: "benchnotes", text: "x" }))).toBe(
      false
    );
    expect(
      isDetailsAnswer(block({ kind: "notes", text: "x", section_index: 0 }))
    ).toBe(false);
  });

  it("words the tooltip and the hidden suffix", () => {
    expect(inlineTitle(block({ kind: "details", text: "Q" }))).toBe(
      "Box label — from Details"
    );
    expect(
      inlineTitle(block({ kind: "benchnotes", text: "Same as “Reasons”" }))
    ).toBe("Box label — Same as “Reasons”");
    expect(
      inlineTitle(block({ kind: "notes", text: "S", section_index: 0 }))
    ).toBe("Box label — from your notes");
    expect(fromDetailsSuffix(block({ kind: "details", text: "Q" }))).toBe(
      " (from Details: Box label)"
    );
  });
});

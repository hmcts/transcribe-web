import { describe, expect, it } from "vitest";
import {
  type DictationSection,
  fitTranscript,
  notPrintedSections,
  type SectionedTranscript,
  wordsIn,
} from "@/components/audio/dictation/types";

// DIAAT-547, workspace-13: dictation left under another template's box is kept apart, listed as
// "Not printed" and never deleted.

const entry = (text: string) => ({
  speaker: "Judge",
  text,
  timestamp: "10:00",
});
const SECTIONS: DictationSection[] = [
  { key: "box:A", label: "A", color: "bg-blue-500" },
  { key: "box:B", label: "B", color: "bg-amber-500" },
];
const TRANSCRIPT: SectionedTranscript = {
  "box:A": [entry("In A.")],
  "box:B": [],
  "box:Gone": [entry("From the old template.")],
  background: [entry("Before the templates loaded.")],
};

describe("notPrintedSections", () => {
  it("is a box of another template that has text", () => {
    expect(
      notPrintedSections(TRANSCRIPT, SECTIONS, new Set(["A", "B"]))
    ).toEqual([{ key: "box:Gone", label: "Gone", color: "bg-neutral-400" }]);
  });

  it("is not a section of the page, a box the template has, or one with no text", () => {
    const transcript: SectionedTranscript = {
      ...TRANSCRIPT,
      "box:Single": [entry("Under the one box")],
      "box:Empty": [],
    };
    const tags = new Set(["A", "B", "Single"]);
    expect(
      notPrintedSections(transcript, SECTIONS, tags).map((s) => s.key)
    ).toEqual(["box:Gone"]);
  });

  it("does not take the pre-template section, which joins the first as it always did", () => {
    expect(
      notPrintedSections({ background: [entry("x")] }, SECTIONS, new Set())
    ).toEqual([]);
  });
});

describe("fitTranscript with sections kept apart", () => {
  it("joins what is left over to the first section, as before, when none are kept apart", () => {
    const fitted = fitTranscript(TRANSCRIPT, SECTIONS);
    expect(fitted["box:A"]?.map((e) => e.text)).toEqual([
      "From the old template.",
      "Before the templates loaded.",
      "In A.",
    ]);
  });

  it("leaves a section kept apart out, and joins the rest", () => {
    const fitted = fitTranscript(TRANSCRIPT, SECTIONS, new Set(["box:Gone"]));
    expect(fitted["box:A"]?.map((e) => e.text)).toEqual([
      "Before the templates loaded.",
      "In A.",
    ]);
    expect(Object.keys(fitted)).toEqual(["box:A", "box:B"]);
  });

  it("does not change what it is given: nothing is deleted", () => {
    const before = JSON.stringify(TRANSCRIPT);
    fitTranscript(TRANSCRIPT, SECTIONS, new Set(["box:Gone"]));
    expect(JSON.stringify(TRANSCRIPT)).toBe(before);
  });
});

describe("wordsIn", () => {
  it("counts words, not spaces", () => {
    expect(
      wordsIn([entry("One  two\nthree"), entry("  "), entry("four")])
    ).toBe(4);
    expect(wordsIn([])).toBe(0);
  });
});

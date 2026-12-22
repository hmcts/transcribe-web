import { describe, expect, it } from "vitest";
import {
  buildRuns,
  drawsWords,
  hasUnsureWords,
  shownPieces,
} from "@/lib/recording/display-runs";
import type { TranscriptSegment, Word } from "@/lib/recording/types";
import { alignWordsToDisplayTokens } from "@/lib/recording/word-alignment";

function wordsOf(text: string, confidences: number[] = []): Word[] {
  return text.split(" ").map((word, i) => ({
    text: word.toLowerCase(),
    startTime: 10 + i,
    endTime: 10.8 + i,
    confidence: confidences[i] ?? 0.95,
  }));
}

function section(overrides: Partial<TranscriptSegment>): TranscriptSegment {
  return {
    id: "s1",
    speaker: "Speaker 1",
    speakerColor: "#000",
    text: "The claim was adjourned",
    startTime: 10,
    duration: 4,
    ...overrides,
  };
}

describe("buildRuns", () => {
  it("groups words by confidence and splices in a correction", () => {
    const tokens = alignWordsToDisplayTokens(
      "one two three four",
      wordsOf("one two three four", [0.9, 0.3, 0.3, 0.9])
    );
    expect(
      buildRuns(
        tokens,
        [{ startWordIndex: 3, endWordIndex: 3, text: "five" }],
        0.65
      )
    ).toEqual([
      { kind: "original", start: 0, end: 0, lowConfidence: false },
      { kind: "original", start: 1, end: 2, lowConfidence: true },
      {
        kind: "corrected",
        start: 3,
        end: 3,
        text: "five",
        wordStart: 3,
        wordEnd: 3,
      },
    ]);
  });

  it("shows no low confidence once accepted", () => {
    const tokens = alignWordsToDisplayTokens(
      "one two",
      wordsOf("one two", [0.3, 0.3])
    );
    expect(buildRuns(tokens, undefined, 0.65, true)).toEqual([
      { kind: "original", start: 0, end: 1, lowConfidence: false },
    ]);
  });

  it("merges corrections that land on the same display token", () => {
    const words = wordsOf("pa slash one two");
    const tokens = alignWordsToDisplayTokens("PA/12 heard", [
      ...words,
      { text: "heard", startTime: 14, endTime: 14.5, confidence: 0.9 },
    ]);
    const runs = buildRuns(
      tokens,
      [
        { startWordIndex: 2, endWordIndex: 2, text: "B" },
        { startWordIndex: 0, endWordIndex: 1, text: "A" },
      ],
      0.65
    );
    expect(runs[0]).toMatchObject({ kind: "corrected", text: "A B" });
  });
});

describe("drawsWords", () => {
  it("draws words only without a whole-section correction", () => {
    expect(drawsWords(section({ words: wordsOf("a b") }))).toBe(true);
    expect(
      drawsWords(section({ words: wordsOf("a b"), correctedText: "" }))
    ).toBe(false);
    expect(drawsWords(section({}))).toBe(false);
  });
});

describe("hasUnsureWords", () => {
  const unsure = section({
    text: "The claim was adjourned",
    words: wordsOf("The claim was adjourned", [0.9, 0.3]),
  });

  it.each([
    ["one below the threshold", unsure, true],
    ["one at the threshold", { ...unsure, words: wordsOf("a", [0.65]) }, false],
    [
      "one corrected since",
      {
        ...unsure,
        wordCorrections: [{ startWordIndex: 1, endWordIndex: 1, text: "case" }],
      },
      false,
    ],
    ["an accepted section", { ...unsure, accepted: true }, false],
    ["a retyped section", { ...unsure, correctedText: "The case" }, false],
    ["a section without word times", section({ confidence: 0.3 }), false],
  ])("%s", (_, segment, expected) => {
    expect(hasUnsureWords(segment, 0.65)).toBe(expected);
  });
});

describe("shownPieces", () => {
  it("is one paragraph for a whole-section correction", () => {
    expect(
      shownPieces(
        section({ words: wordsOf("a b"), correctedText: "Fixed text." })
      )
    ).toEqual([{ text: "Fixed text." }]);
  });

  it("is the text as given without word times", () => {
    expect(shownPieces(section({ text: "Plain  words" }))).toEqual([
      { text: "Plain  words" },
    ]);
  });

  it("is each display token with its time", () => {
    expect(
      shownPieces(
        section({
          text: "The claim, adjourned.",
          words: wordsOf("the claim adjourned"),
        })
      )
    ).toEqual([
      { text: "The", startTime: 10 },
      { text: "claim,", startTime: 11 },
      { text: "adjourned.", startTime: 12 },
    ]);
  });

  it("puts a correction's text in place of the tokens it replaces", () => {
    expect(
      shownPieces(
        section({
          text: "The claim was adjourned",
          words: wordsOf("the claim was adjourned"),
          wordCorrections: [
            { startWordIndex: 1, endWordIndex: 2, text: "appeal is" },
          ],
        })
      )
    ).toEqual([
      { text: "The", startTime: 10 },
      { text: "appeal is", startTime: 11 },
      { text: "adjourned", startTime: 13 },
    ]);
  });
});

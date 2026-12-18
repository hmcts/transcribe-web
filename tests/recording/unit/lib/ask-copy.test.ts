import { describe, expect, it } from "vitest";
import type { AskSource } from "@/lib/ask/answer";
import { answerToCopy, WORDS_TO_CHECK } from "@/lib/ask/copy";

// DIAAT-537: an answer copied with its sources.

const OPEN_QUOTE = String.fromCodePoint(0x201c);
const CLOSE_QUOTE = String.fromCodePoint(0x201d);

function source(n: number, overrides: Partial<AskSource> = {}): AskSource {
  return {
    n,
    dayId: "day-1",
    day: "Day 1",
    segmentId: `day-1-s${n}`,
    startTime: 3,
    speaker: "Speaker 1",
    text: `Passage ${n}.`,
    checkWords: false,
    ...overrides,
  };
}

const ASHBY = source(4, {
  speaker: "Ms Ashby",
  startTime: 893,
  text: "I got there at six.",
  day: "Day 2",
});
const HALE = source(2, {
  speaker: "Mr Hale",
  startTime: 61,
  text: "It was dark.",
});

describe("an answer to copy", () => {
  it("numbers its citations as the panel does, then lists its sources by those numbers", () => {
    expect(
      answerToCopy("At six [4], in the dark [2].", [ASHBY, HALE], false)
    ).toBe(
      [
        "At six [1], in the dark [2].",
        "",
        "Sources",
        `[1] Ms Ashby, 14:53 into the recording: ${OPEN_QUOTE}I got there at six.${CLOSE_QUOTE}`,
        `[2] Mr Hale, 1:01 into the recording: ${OPEN_QUOTE}It was dark.${CLOSE_QUOTE}`,
      ].join("\n")
    );
  });

  it("names the day of a time in a hearing of several days", () => {
    expect(answerToCopy("At six [4].", [ASHBY], true)).toContain(
      "[1] Ms Ashby, 14:53 into the recording on Day 2:"
    );
  });

  it("numbers each source a citation names, and keeps a number in brackets that names none as written", () => {
    expect(
      answerToCopy("In [2019] it was dark [2, 4].", [ASHBY, HALE], false).split(
        "\n"
      )[0]
    ).toBe("In [2019] it was dark [2][1].");
  });

  it("keeps paragraphs and lists, without the answer's bold marks", () => {
    expect(
      answerToCopy(
        "They **both** said:\n- six [4]\n- dark [2]\n\nNothing else.",
        [ASHBY, HALE],
        false
      ).split("\n\nSources")[0]
    ).toBe("They both said:\n\n- six [1]\n- dark [2]\n\nNothing else.");
  });

  it("numbers an ordered list", () => {
    expect(
      answerToCopy("1. First [2]\n2. Then [4]", [HALE, ASHBY], false).split(
        "\n\n"
      )[0]
    ).toBe("1. First [1]\n2. Then [2]");
  });

  it("starts with what the panel says the answer is", () => {
    expect(
      answerToCopy("Nothing was said about that.", [], false, "not_found")
    ).toBe("Not found\n\nNothing was said about that.");
  });

  it("marks each source with words to check, under the panel's note about them", () => {
    const unsure = { ...HALE, checkWords: true };
    expect(
      answerToCopy("At six [4], in the dark [2].", [ASHBY, unsure], false)
        .split("\n")
        .slice(2)
    ).toEqual([
      "Sources",
      WORDS_TO_CHECK,
      `[1] Ms Ashby, 14:53 into the recording: ${OPEN_QUOTE}I got there at six.${CLOSE_QUOTE}`,
      `[2] Mr Hale, 1:01 into the recording: ${OPEN_QUOTE}It was dark.${CLOSE_QUOTE} (Check words)`,
    ]);
  });

  it("leaves out the note for an answer that's for the judge to decide, as the panel does, but still marks the source", () => {
    const copied = answerToCopy(
      "At six [4].",
      [{ ...ASHBY, checkWords: true }],
      false,
      "for_you_to_decide"
    );
    expect(copied).not.toContain(WORDS_TO_CHECK);
    expect(copied.endsWith(" (Check words)")).toBe(true);
  });

  it("is the answer alone when it has no sources", () => {
    expect(answerToCopy("Nothing was said about that.", [], false)).toBe(
      "Nothing was said about that."
    );
  });
});

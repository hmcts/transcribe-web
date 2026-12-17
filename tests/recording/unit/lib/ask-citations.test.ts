import { describe, expect, it } from "vitest";
import type { AskSource } from "@/lib/ask/answer";
import {
  blocksOf,
  provisionalNumbers,
  sourcesCited,
  whenSaid,
  wordsOf,
} from "@/lib/ask/citations";

// DIAAT-533: an answer is shown as paragraphs and short lists, with each
// citation in its place, numbered by the sources it names.

const EN_DASH = String.fromCodePoint(0x2013);
const BULLET = String.fromCodePoint(0x2022);

function source(n: number, overrides: Partial<AskSource> = {}): AskSource {
  return {
    n,
    dayId: "day-1",
    day: "",
    segmentId: `s${n}`,
    startTime: 3,
    speaker: "Speaker 1",
    text: `Passage ${n}.`,
    checkWords: false,
    ...overrides,
  };
}

describe("an answer's blocks", () => {
  it("are paragraphs, with each citation in its place", () => {
    expect(blocksOf("It arrived at Dover [1], at six [2][3].")).toEqual([
      {
        kind: "paragraph",
        parts: [
          { kind: "text", text: "It arrived at Dover " },
          { kind: "citation", ranges: [[1, 1]], written: "[1]" },
          { kind: "text", text: ", at six " },
          { kind: "citation", ranges: [[2, 2]], written: "[2]" },
          { kind: "citation", ranges: [[3, 3]], written: "[3]" },
          { kind: "text", text: "." },
        ],
      },
    ]);
  });

  it.each([
    [
      "[3, 7]",
      [
        [3, 3],
        [7, 7],
      ],
    ],
    [
      "[3; 7]",
      [
        [3, 3],
        [7, 7],
      ],
    ],
    ["[3-5]", [[3, 5]]],
    [`[3${EN_DASH}5]`, [[3, 5]]],
    ["[ 4 ]", [[4, 4]]],
    [
      "[9-2, 4]",
      [
        [9, 2],
        [4, 4],
      ],
    ],
  ])("read %s as the API reads it", (citation, ranges) => {
    expect(blocksOf(`Said ${citation}.`)[0]).toEqual({
      kind: "paragraph",
      parts: [
        { kind: "text", text: "Said " },
        { kind: "citation", ranges, written: citation },
        { kind: "text", text: "." },
      ],
    });
  });

  it.each([
    "[a]",
    "[12345]",
    "[1.5]",
    "[]",
  ])("leave %s as words: it names no passage", (words) => {
    expect(blocksOf(`See ${words}`)).toEqual([
      { kind: "paragraph", parts: [{ kind: "text", text: `See ${words}` }] },
    ]);
  });

  it("join lines into one paragraph, and start another after a blank line", () => {
    const blocks = blocksOf("First line\nsecond line.\n\n  \nNext.");

    expect(blocks).toEqual([
      {
        kind: "paragraph",
        parts: [{ kind: "text", text: "First line second line." }],
      },
      { kind: "paragraph", parts: [{ kind: "text", text: "Next." }] },
    ]);
  });

  it("make lists of lines that start with a bullet or a number, each item with its citations", () => {
    const blocks = blocksOf(
      `Two things:\n- the date [1]\n* the time [2]\n${BULLET} the place\n1. first [3]\n2) second\nAfter.`
    );

    expect(blocks).toEqual([
      { kind: "paragraph", parts: [{ kind: "text", text: "Two things:" }] },
      {
        kind: "list",
        ordered: false,
        items: [
          [
            { kind: "text", text: "the date " },
            { kind: "citation", ranges: [[1, 1]], written: "[1]" },
          ],
          [
            { kind: "text", text: "the time " },
            { kind: "citation", ranges: [[2, 2]], written: "[2]" },
          ],
          [{ kind: "text", text: "the place" }],
        ],
      },
      {
        kind: "list",
        ordered: true,
        items: [
          [
            { kind: "text", text: "first " },
            { kind: "citation", ranges: [[3, 3]], written: "[3]" },
          ],
          [{ kind: "text", text: "second" }],
        ],
      },
      { kind: "paragraph", parts: [{ kind: "text", text: "After." }] },
    ]);
  });

  it("drop the marks of bold text", () => {
    expect(blocksOf("**Yes**, __at six__ [1]")[0]).toEqual({
      kind: "paragraph",
      parts: [
        { kind: "text", text: "Yes, at six " },
        { kind: "citation", ranges: [[1, 1]], written: "[1]" },
      ],
    });
  });

  it("leave out a citation still being written, but only while it is", () => {
    expect(blocksOf("At six [1", false)).toEqual([
      { kind: "paragraph", parts: [{ kind: "text", text: "At six" }] },
    ]);
    expect(blocksOf("At six [1, 2-", false)).toEqual([
      { kind: "paragraph", parts: [{ kind: "text", text: "At six" }] },
    ]);
    expect(blocksOf("At six [1")).toEqual([
      { kind: "paragraph", parts: [{ kind: "text", text: "At six [1" }] },
    ]);
  });

  it("are none for an answer with no words yet", () => {
    expect(blocksOf("")).toEqual([]);
    expect(blocksOf("[", false)).toEqual([]);
  });
});

describe("the sources a citation names", () => {
  const sources = [source(5), source(2), source(7)];

  it("are the sources it names by number", () => {
    expect(sourcesCited([[5, 5]], sources)).toEqual([sources[0]]);
  });

  it("are every source in a range, in order", () => {
    expect(sourcesCited([[1, 9]], sources).map((s) => s.n)).toEqual([2, 5, 7]);
  });

  it("are both ends of a range written backwards, and nothing between", () => {
    expect(sourcesCited([[7, 2]], sources).map((s) => s.n)).toEqual([7, 2]);
  });

  it("are each source once, and none for a number that names none", () => {
    expect(
      sourcesCited(
        [
          [5, 5],
          [9, 9],
          [5, 5],
        ],
        sources
      ).map((s) => s.n)
    ).toEqual([5]);
  });
});

describe("while an answer is written", () => {
  it("its citations are numbered in the order their numbers are first cited", () => {
    const numbers = provisionalNumbers(
      blocksOf("First [7].\n- then [3-5]\n- and [7]\n\nLast [3].")
    );

    expect([...numbers]).toEqual([
      [7, 1],
      [3, 2],
      [5, 3],
    ]);
  });
});

describe("an answer read out", () => {
  it("is its words without its citations, each paragraph and item a sentence", () => {
    const words = wordsOf(
      blocksOf(
        "Yes [1]. It was raised on day two [2]\n\n- the date [3] ,\n- the time?\n- [4]"
      ),
      [source(1), source(2), source(3), source(4)]
    );

    expect(words).toBe("Yes. It was raised on day two. the date,. the time?");
  });

  it("keeps a number in brackets that names no source, as the answer wrote it", () => {
    const words = wordsOf(blocksOf("Signed in [2023], at six [1]."), [
      source(1),
    ]);

    expect(words).toBe("Signed in [2023], at six.");
  });
});

describe("when a passage was said", () => {
  it("is its time in a hearing of one day", () => {
    expect(whenSaid(source(1, { startTime: 893.6, day: "Day 1" }), false)).toBe(
      "14:53"
    );
  });

  it("is its time and its day in a hearing of several days", () => {
    expect(whenSaid(source(1, { startTime: 893, day: "Day 2" }), true)).toBe(
      "14:53 on Day 2"
    );
  });

  it("is its time alone when the API didn't say which day", () => {
    expect(whenSaid(source(1, { startTime: 61 }), true)).toBe("1:01");
  });
});

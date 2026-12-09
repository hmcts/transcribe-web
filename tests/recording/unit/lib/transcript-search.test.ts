import { describe, expect, it } from "vitest";
import {
  foldForSearch,
  hitAt,
  indexDay,
  LEAD_IN_SECONDS,
  MAX_QUERY_LENGTH,
  marksBySection,
  marksWithin,
  searchDay,
  searchPattern,
} from "@/lib/recording/transcript-search";
import type { TranscriptSegment, Word } from "@/lib/recording/types";

function wordsOf(text: string, start: number): Word[] {
  return text.split(/\s+/).map((word, i) => ({
    text: word.toLowerCase(),
    startTime: start + i,
    endTime: start + i + 0.8,
    confidence: 0.95,
  }));
}

function section(
  id: string,
  text: string,
  startTime: number,
  overrides: Partial<TranscriptSegment> = {}
): TranscriptSegment {
  return {
    id,
    speaker: "Speaker 1",
    speakerColor: "#000",
    text,
    startTime,
    duration: 30,
    words: wordsOf(text, startTime),
    ...overrides,
  };
}

function find(query: string, segments: TranscriptSegment[]) {
  const pattern = searchPattern(query);
  if (!pattern) throw new Error(`no pattern for ${query}`);
  const index = indexDay("day-1", segments);
  const matches = searchDay(index, pattern);
  return Array.from(matches.starts, (_, place) => hitAt(index, matches, place));
}

describe("foldForSearch", () => {
  it("keeps the length and folds case, accents and apostrophes", () => {
    const text = "Café ŵyr’s PA/05217 – OK then";
    const folded = foldForSearch(text);
    expect(folded).toHaveLength(text.length);
    expect(folded).toBe("cafe wyr's pa 05217   ok then");
  });

  it("keeps a character beyond the basic plane as it is, so places still line up", () => {
    const text = "😀 Court 𝒜";
    const folded = foldForSearch(text);
    expect(folded).toHaveLength(text.length);
    expect(folded).toBe("😀 court 𝒜");
  });
});

describe("searchPattern", () => {
  it("needs two letters or digits", () => {
    expect(searchPattern("")).toBeNull();
    expect(searchPattern(" a ")).toBeNull();
    expect(searchPattern("'")).toBeNull();
    expect(searchPattern("a.b")).not.toBeNull();
    expect(searchPattern("ab")).not.toBeNull();
  });

  it("treats pattern characters as punctuation", () => {
    expect(find(".*?[claim", [section("s1", "The claim", 0)])).toHaveLength(1);
  });

  it("reads no more than the longest query", () => {
    const pattern = searchPattern(`${"a".repeat(MAX_QUERY_LENGTH)}bbb`);
    expect(pattern?.source).not.toContain("b");
  });
});

describe("searching a day", () => {
  const segments = [
    section("s1", "Arthur started the article on the claimant’s café.", 10),
    section("s2", "Case PA/05217/2025 is adjourned until Monday.", 60),
  ];

  it("matches from the start of a word, not inside one", () => {
    expect(find("art", segments).map((hit) => hit.match)).toEqual([
      "Art",
      "art",
    ]);
  });

  it("finds a word typed with its accents as marks of their own", () => {
    const segments = [section("s1", "The résumé was filed.", 10)];

    expect(find("re\u0301sume\u0301", segments)).toHaveLength(1);
  });

  it("ignores case, accents and the kind of apostrophe", () => {
    expect(find("CAFE", segments)).toHaveLength(1);
    expect(find("claimant's", segments).map((hit) => hit.match)).toEqual([
      "claimant’s",
    ]);
  });

  it("finds a word in quotation marks, or beside an apostrophe that is not within a word", () => {
    const quoted = [
      section("s1", "He said ‘reasonable’ and then 'reasonable'.", 10),
      section("s2", "'Cause the judges' bundle was late.", 40),
    ];

    expect(find("reasonable", quoted).map((hit) => hit.match)).toEqual([
      "reasonable",
      "reasonable",
    ]);
    expect(find("cause", quoted)).toHaveLength(1);
    expect(find("judges bundle", quoted).map((hit) => hit.match)).toEqual([
      "judges' bundle",
    ]);
    expect(find("‘reasonable’", quoted)).toHaveLength(2);
  });

  it("finds a phrase across words and across punctuation", () => {
    expect(find("the article", segments)).toHaveLength(1);
    expect(find("pa 05217", segments).map((hit) => hit.match)).toEqual([
      "PA/05217",
    ]);
    expect(find("2025", segments)).toHaveLength(1);
  });

  it("finds the start of a word that goes on", () => {
    expect(find("adjourn", segments).map((hit) => hit.match)).toEqual([
      "adjourn",
    ]);
  });

  it("does not run a phrase from one section into the next", () => {
    expect(find("café case", segments)).toHaveLength(0);
  });

  it("lists matches in page order with their sections", () => {
    expect(find("the", segments).map((hit) => hit.sectionId)).toEqual([
      "s1",
      "s1",
    ]);
  });

  it("finds every match in a day with more of them than it first makes room for", () => {
    const text = Array.from({ length: 100 }, () => "court").join(" ");
    const pattern = searchPattern("court") as RegExp;
    const matches = searchDay(
      indexDay("day-1", [section("s1", text, 0)]),
      pattern
    );
    const places = Array.from({ length: 100 }, (_, place) => place * 6);
    expect(Array.from(matches.starts)).toEqual(places);
    expect(Array.from(matches.ends)).toEqual(places.map((start) => start + 5));
  });

  it("places a match right far into a long day", () => {
    const [hit] = find("target", [
      section("s1", `${"court ".repeat(3000)}target`, 0),
    ]);

    expect(hit.match).toBe("target");
    expect(hit.from).toBe(3000 * 6);
  });
});

describe("the text that is searched", () => {
  it("is a correction's text, not the words it replaced", () => {
    const corrected = section("s1", "The claim was adjourned", 0, {
      wordCorrections: [{ startWordIndex: 1, endWordIndex: 1, text: "appeal" }],
    });
    expect(find("claim", [corrected])).toHaveLength(0);
    expect(find("the appeal was", [corrected])).toHaveLength(1);
  });

  it("is a whole-section correction, not the words under it", () => {
    const rewritten = section("s1", "The claim was adjourned", 0, {
      correctedText: "The hearing resumed.",
    });
    expect(find("claim", [rewritten])).toHaveLength(0);
    expect(find("resumed", [rewritten])).toHaveLength(1);
  });

  it("is the text of a section without word times", () => {
    const plain = section("s1", "Without   word times", 0, {
      words: undefined,
    });
    expect(find("without word", [plain])).toHaveLength(1);
  });

  it("leaves out announcements and speakers' names", () => {
    const announcement = section("a1", "Please wait to be admitted", 0, {
      kind: "announcement",
      words: undefined,
    });
    const named = section("s1", "Good morning", 40, { speaker: "Judge Wait" });
    expect(find("wait", [announcement, named])).toHaveLength(0);
  });
});

describe("a match's place", () => {
  it("plays from a little before its first word, within its section", () => {
    const [early] = find("started", [section("s1", "Arthur started", 10)]);
    expect(early.time).toBe(11);
    expect(early.seekTime).toBe(10);
    const [later] = find("five", [
      section("s1", "one two three four five", 10),
    ]);
    expect(later.time).toBe(14);
    expect(later.seekTime).toBe(14 - LEAD_IN_SECONDS);
  });

  it("plays a paragraph from its start", () => {
    const [hit] = find("resumed", [
      section("s1", "a b", 30, { correctedText: "It resumed." }),
    ]);
    expect(hit.seekTime).toBe(30);
    expect(hit.time).toBe(30);
  });

  it("gives up to ten words either side, within its section", () => {
    const words = Array.from({ length: 30 }, (_, i) => `w${i}`);
    words[15] = "target";
    const [hit] = find("target", [
      section("s0", "x", 0),
      section("s1", words.join(" "), 10),
      section("s2", "y", 50),
    ]);
    expect(hit.before).toBe("…w5 w6 w7 w8 w9 w10 w11 w12 w13 w14 ");
    expect(hit.match).toBe("target");
    expect(hit.after).toBe(" w16 w17 w18 w19 w20 w21 w22 w23 w24 w25…");
    const [short] = find("w1", [
      section("s0", "v0", 0),
      section("s1", "w0 w1 w2", 10),
      section("s2", "w3", 20),
    ]);
    expect(short.before).toBe("w0 ");
    expect(short.after).toBe(" w2");
  });
});

describe("marks", () => {
  it("marks each section's matches and the current one", () => {
    const segments = [
      section("s1", "the claim and the claim", 0),
      section("s2", "no match", 20),
      section("s3", "the claim", 40),
    ];
    const index = indexDay("day-1", segments);
    const matches = searchDay(index, searchPattern("the claim") as RegExp);
    const marks = marksBySection(index, matches, 2);
    expect(marks.get("s1")).toEqual({
      ranges: [
        [0, 9],
        [14, 23],
      ],
    });
    expect(marks.has("s2")).toBe(false);
    expect(marks.get("s3")).toEqual({ ranges: [[0, 9]], current: 0 });
  });

  it("splits a mark over the pieces it covers", () => {
    const marks = {
      ranges: [
        [0, 9],
        [14, 23],
      ] as const,
      current: 1,
    };
    expect(marksWithin(marks, 0, 4)).toEqual([
      { from: 0, to: 4, current: false, opens: true, closes: false },
    ]);
    expect(marksWithin(marks, 4, 6)).toEqual([
      { from: 0, to: 5, current: false, opens: false, closes: true },
    ]);
    expect(marksWithin(marks, 10, 4)).toEqual([]);
    expect(marksWithin(marks, 12, 6)).toEqual([
      { from: 2, to: 6, current: true, opens: true, closes: false },
    ]);
  });

  it("says which piece opens and which closes a mark over three pieces", () => {
    const marks = { ranges: [[2, 12]] as const };
    const pieces = [
      [0, 5],
      [5, 1],
      [6, 9],
    ].map(([at, length]) => marksWithin(marks, at, length)[0]);
    expect(pieces).toEqual([
      { from: 2, to: 5, current: false, opens: true, closes: false },
      { from: 0, to: 1, current: false, opens: false, closes: false },
      { from: 0, to: 6, current: false, opens: false, closes: true },
    ]);
    expect(marksWithin(marks, 0, 20)).toEqual([
      { from: 2, to: 12, current: false, opens: true, closes: true },
    ]);
  });

  it("closes a mark in a piece that ends where the mark does", () => {
    expect(marksWithin({ ranges: [[5, 13]] }, 5, 8)).toEqual([
      { from: 0, to: 8, current: false, opens: true, closes: true },
    ]);
  });
});

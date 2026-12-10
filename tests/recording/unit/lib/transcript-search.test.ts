import { describe, expect, it } from "vitest";
import {
  anchorAt,
  foldForSearch,
  hitAt,
  indexDay,
  LEAD_IN_SECONDS,
  MAX_QUERY_LENGTH,
  marksBySection,
  marksWithin,
  placeOfAnchor,
  placesThroughEdit,
  type ResultAnchor,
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

  it("keeps a Hangul syllable and a vowel sign written in two parts whole", () => {
    const text = "한국 학교 கொடி කේක";
    expect(foldForSearch(text)).toBe(text);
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

  it("counts no accent or other unseen character as a letter", () => {
    expect(searchPattern("\u0301\u0301")).toBeNull();
    expect(searchPattern("a\u00ad\u200d")).toBeNull();
  });

  it.each([
    ["an emoji", "\ud83d\ude00"],
    ["two emoji", "\ud83d\ude00\ud83d\ude00"],
    ["a letter and an emoji", "a\ud83d\ude00"],
    ["a letter written in two UTF-16 units", "\ud835\udc00"],
  ])("counts %s as fewer than two letters or digits", (_, query) => {
    expect(searchPattern(query)).toBeNull();
  });

  it("counts a letter written in two UTF-16 units as one", () => {
    expect(searchPattern("\ud835\udc00b")).not.toBeNull();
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

  it.each([
    ["an accent stored as a mark of its own", "\u0301"],
    ["a soft hyphen", "\u00ad"],
    ["a zero-width non-joiner", "\u200c"],
    ["a zero-width joiner", "\u200d"],
    ["a word joiner", "\u2060"],
    ["a zero-width no-break space", "\ufeff"],
  ])("finds a correction's word with %s in it, and marks all of it", (_, unseen) => {
    const word = `re${unseen}sume${unseen}`;
    const segments = [
      section("s1", "The resume was filed.", 10, {
        correctedText: `The ${word} was filed.`,
      }),
    ];

    for (const query of ["resume", "résumé", `re${unseen}sume`]) {
      expect(find(query, segments).map((hit) => hit.match)).toEqual([word]);
    }
    expect(
      find(`re${unseen}sume`, [section("s2", "The resume was filed.", 10)])
    ).toHaveLength(1);
  });

  it("starts a match after an unseen character before a word, not after one within it", () => {
    const segments = [
      section("s1", "Smith said McDonald.", 10, {
        correctedText: "\ufeffSmith said Mc\u00adDonald.",
      }),
    ];

    expect(find("smith", segments).map((hit) => hit.match)).toEqual(["Smith"]);
    expect(find("donald", segments)).toHaveLength(0);
  });

  it("takes a quotation mark after an unseen character as one, not as an apostrophe", () => {
    const segments = [
      section("s1", "'Hello' he said.", 10, {
        correctedText: "\ufeff'Hello' he said.",
      }),
    ];

    expect(find("hello", segments).map((hit) => hit.match)).toEqual(["Hello"]);
  });

  it("matches words with an unseen character among the spaces between them", () => {
    const segments = [
      section("s1", "Is the court ready?", 10, {
        correctedText: "Is the \u00ad court ready?",
      }),
    ];

    expect(find("the court", segments)).toHaveLength(1);
  });

  it("tells apart words whose syllables or vowel signs begin the same", () => {
    const korean = [section("s1", "학교 한국", 10)];
    const tamil = [section("s1", "கெடி கொடி", 10)];
    const sinhala = [section("s1", "කෙක කේක", 10)];

    expect(find("한국", korean).map((hit) => hit.match)).toEqual(["한국"]);
    expect(find("கொடி", tamil).map((hit) => hit.match)).toEqual(["கொடி"]);
    expect(find("කේක", sinhala).map((hit) => hit.match)).toEqual(["කේක"]);
  });

  it("folds a compatibility ideograph in the text to what a query typed with it becomes", () => {
    const text = "\uF900\uF900";
    expect(find(text, [section("s1", text, 10)])).toHaveLength(1);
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
    const index = indexDay("day-1", [
      section("s1", `${"court ".repeat(3000)}target`, 0),
    ]);
    const matches = searchDay(index, searchPattern("target") as RegExp);

    expect(Array.from(matches.starts)).toEqual([3000 * 6]);
    expect(hitAt(index, matches, 0).match).toBe("target");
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

describe("every result of a day found again at once once its text has changed", () => {
  const court = searchPattern("court") as RegExp;
  const searched = (segments: TranscriptSegment[], pattern = court) => {
    const index = indexDay("day-1", segments);
    return { index, matches: searchDay(index, pattern) };
  };
  const placesFrom = (
    was: TranscriptSegment[],
    now: TranscriptSegment[],
    pattern = court
  ) => {
    const before = searched(was, pattern);
    const after = searched(now, pattern);
    return Array.from(
      placesThroughEdit(
        before.index,
        before.matches,
        after.index,
        after.matches
      )
    );
  };
  const first = section("s1", "The court will sit.", 10);
  const last = section("s3", "The court rose.", 70);
  const ready = section("s2", "Court is ready. The court is.", 40);

  const eachFound = (
    was: TranscriptSegment[],
    now: TranscriptSegment[],
    pattern = court
  ) => {
    const before = searched(was, pattern);
    const after = searched(now, pattern);
    return Array.from(before.matches.starts, (_, place) => {
      const found = placeOfAnchor(
        after.index,
        after.matches,
        anchorAt(before.index, before.matches, place)
      );
      return found.found ? found.place : -1;
    });
  };

  it.each([
    [
      "a sentence put before them",
      "Court rose. Court is ready. The court is.",
      [0, 2, 3, 4],
    ],
    ["the sentence the first starts taken out", "The court is.", [0, -1, 1, 2]],
    [
      "one save putting a sentence before them and changing them",
      "Court rose. Court is ready now. Court.",
      [0, -1, -1, 4],
    ],
    [
      "one save changing them either side of a sentence like theirs",
      "Court is late. Court is ready. The court is now.",
      [0, -1, -1, 4],
    ],
    [
      "a word in the first edited",
      "Count is ready. The court is.",
      [0, -1, 1, 2],
    ],
  ])("finds each as a result anchored there is found, with %s", (_, text, places) => {
    const was = [first, ready, last];
    const now = [first, section("s2", text, 40), last];

    expect(placesFrom(was, now)).toEqual(places);
    expect(eachFound(was, now)).toEqual(places);
  });

  it.each([
    [
      "the first two",
      [
        section(
          "s12",
          "The court will sit now. Court rose. Court is ready. The court is.",
          10
        ),
        last,
      ],
      [0, 2, 3, 4],
    ],
    [
      "the last two",
      [
        first,
        section(
          "s23",
          "Court is ready. The court is. Court. The court rose.",
          40
        ),
      ],
      [0, 1, 2, 4],
    ],
  ])("finds each as a result anchored there is found, with %s sections combined and edited", (_, now, places) => {
    const was = [first, ready, last];

    expect(placesFrom(was, now)).toEqual(places);
    expect(eachFound(was, now)).toEqual(places);
  });

  it.each([
    [
      "put in",
      "court alpha, court bravo.",
      "court alpha, court new, court bravo.",
      [0, 2],
    ],
    [
      "taken out",
      "court alpha, court bravo, court charlie.",
      "court alpha, court charlie.",
      [0, -1, 1],
    ],
  ])("finds the results either side of a match %s in the middle of their section", (_, was, now, places) => {
    expect(
      placesFrom([section("s1", was, 10)], [section("s1", now, 10)])
    ).toEqual(places);
  });

  it.each([
    ".",
    "?",
    "!",
    ",",
    ";",
    ":",
  ])("finds the results either side of a match put in between phrases ended by %s", (stop) => {
    expect(
      placesFrom(
        [section("s1", `court alpha${stop} court bravo.`, 10)],
        [section("s1", `court alpha${stop} court new${stop} court bravo.`, 10)]
      )
    ).toEqual([0, 2]);
  });

  it("finds a result after words a save could have put in either side of it by the text either side of it", () => {
    expect(
      placesFrom(
        [section("s1", "The court said yes and the court left.", 10)],
        [
          section(
            "s1",
            "The court said yes and the court said no and the court left.",
            10
          ),
        ]
      )
    ).toEqual([0, 2]);
  });

  it.each([
    ["sentences", "Court. Court. Court.", "Court. Court.", [0, -1, 1]],
    [
      "phrases",
      "court one court two court one court two",
      "court one court two",
      [0, -1, -1, 1],
    ],
  ])("finds the results a cut repeat of %s leaves by the text either side of them", (_, was, now, places) => {
    expect(
      placesFrom([section("s1", was, 10)], [section("s1", now, 10)])
    ).toEqual(places);
  });

  it("takes a word cut where sections are combined to be the one at the break between them, as clear a break as a sentence's end", () => {
    expect(
      placesFrom(
        [section("s1", "court court", 10), section("s2", "court rose", 40)],
        [section("s12", "court court rose", 10)]
      )
    ).toEqual([0, -1, 1]);
  });

  it("finds the result the text as shown keeps once sections are combined, as if the break between them were the space put there", () => {
    expect(
      placesFrom(
        [section("s1", "Yes.", 10), section("s2", "Court court sat.", 40)],
        [section("s12", "Yes. Court sat.", 10)]
      )
    ).toEqual([0, -1]);
  });

  it("finds the results a result anchored there finds, once one of three like sentences is cut", () => {
    const was = [
      section("s1", "The court rose. The court rose. The court rose.", 10),
    ];
    const now = [section("s1", "The court rose. The court rose.", 10)];

    expect(placesFrom(was, now)).toEqual([0, -1, -1]);
    expect(eachFound(was, now)).toEqual([0, -1, -1]);
  });

  it.each([
    ["an accent", "\u0301"],
    ["a soft hyphen", "\u00ad"],
  ])("finds a result where it was once %s is put just after its word, and takes no other result for it", (_, mark) => {
    const jose = searchPattern("jose") as RegExp;
    const said = [section("s1", "Jose said so.", 10)];
    const saidNow = [section("s1", `Jose${mark} said so.`, 10)];
    const left = [section("s1", "Then Jose, then Jose left.", 10)];
    const leftNow = [section("s1", `Then Jose${mark} left.`, 10)];

    expect(placesFrom(said, saidNow, jose)).toEqual([0]);
    expect(eachFound(said, saidNow, jose)).toEqual([0]);
    expect(placesFrom(left, leftNow, jose)).toEqual([0, -1]);
    expect(eachFound(left, leftNow, jose)).toEqual([0, -1]);
  });

  it("finds them in sections combined, and none in a section made an announcement", () => {
    const combined = section("s12", `${first.text} ${ready.text}`, 10);

    expect(placesFrom([first, ready, last], [combined, last])).toEqual([
      0, 1, 2, 3,
    ]);
    expect(
      placesFrom(
        [first, ready, last],
        [
          first,
          { ...ready, kind: "announcement" as const, words: undefined },
          last,
        ]
      )
    ).toEqual([0, -1, -1, 1]);
  });

  it("takes two that had the same text either side as gone once one is cut, as either could be the one left", () => {
    expect(
      placesFrom(
        [section("s1", "Yes, the court rose. Yes, the court rose.", 10)],
        [section("s1", "Yes, the court rose.", 10)]
      )
    ).toEqual([-1, -1]);
  });

  type Saved = readonly [was: TranscriptSegment[], now: TranscriptSegment[]];

  // In one pass, 16 times the text takes 16 times as long; with work for
  // each result that grows with the text, it takes up to 256 times as long.
  // The two are compared rather than held to a time, as a slower machine, or
  // code instrumented for coverage or mutation testing, slows both alike;
  // and each is the fastest of three runs, as other work can hold up one.
  const growthThroughEdit = (save: (size: number) => Saved, size: number) => {
    const fastest = (at: number) => {
      const [was, now] = save(at).map((segments) => searched(segments));
      let ms = Number.POSITIVE_INFINITY;
      for (let run = 0; run < 3; run++) {
        const started = performance.now();
        placesThroughEdit(was.index, was.matches, now.index, now.matches);
        ms = Math.min(ms, performance.now() - started);
      }
      return ms;
    };
    return fastest(16 * size) / fastest(size);
  };

  const long = (text: string) => [
    section("s1", text, 10, { words: undefined }),
  ];

  it("finds every result of a long section again in one pass over it", () => {
    const thenPut = (size: number): Saved => {
      const sat = "The court sat. ".repeat(size);
      const half = sat.length / 2;
      return [long(sat), long(`${sat.slice(0, half)}Then ${sat.slice(half)}`)];
    };

    const places = placesFrom(...thenPut(2048));

    expect(places.every((now, place) => now === place)).toBe(true);
    expect(places).toHaveLength(2048);
    expect(growthThroughEdit(thenPut, 128)).toBeLessThan(64);
  });

  it("finds every result of a long section again in one pass over it once its last half is written again", () => {
    const lastHalfAgain = (size: number): Saved => {
      const sat = "The court sat. ".repeat(size);
      const rose = "The court rose. ".repeat(size / 2);
      return [long(sat), long(`${sat.slice(0, sat.length / 2)}${rose}`)];
    };

    const places = placesFrom(...lastHalfAgain(2048));

    expect(
      places.every((now, place) => now === (place <= 1024 ? place : -1))
    ).toBe(true);
    expect(growthThroughEdit(lastHalfAgain, 128)).toBeLessThan(64);
  });

  it("finds every result of a long section again in one pass over it once its first half is written again", () => {
    const firstHalfAgain = (size: number): Saved => {
      const sat = "The court sat. ".repeat(size);
      const rose = "The court rose. ".repeat(size / 2);
      return [long(sat), long(`${rose}${sat.slice(sat.length / 2)}`)];
    };

    const places = placesFrom(...firstHalfAgain(2048));

    expect(
      places.every(
        (now, place) => now === (place === 0 || place >= 1024 ? place : -1)
      )
    ).toBe(true);
    expect(growthThroughEdit(firstHalfAgain, 128)).toBeLessThan(64);
  });

  it("finds every result of a long section again in one pass over it once one save corrects it in two places far apart", () => {
    const twoCorrected = (size: number): Saved => {
      const days = Array.from(
        { length: size },
        (_, at) => `The court sat on day ${at}. `
      );
      const first = size / 4;
      const last = (3 * size) / 4;
      const corrected = days
        .with(first, `The court sits on day ${first}. `)
        .with(last, `The court rose on day ${last}. `);
      return [long(days.join("")), long(corrected.join(""))];
    };

    const places = placesFrom(...twoCorrected(2048));

    expect(
      places.every(
        (now, place) => now === (place >= 512 && place <= 1536 ? -1 : place)
      )
    ).toBe(true);
    expect(growthThroughEdit(twoCorrected, 128)).toBeLessThan(64);
  });

  it("finds a result again in one pass over a long run of spaces it is beside", () => {
    const spaced = (size: number): Saved => {
      const spaces = " ".repeat(size);
      return [long(`Court${spaces}court.`), long(`Court${spaces} court.`)];
    };

    expect(placesFrom(...spaced(40000))).toEqual([0, 1]);
    expect(growthThroughEdit(spaced, 2500)).toBeLessThan(64);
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

describe("a result found again once its day's text has changed", () => {
  // "court" is at 4, 27 and 44.
  const day = [
    section("s1", "The court will sit.", 10),
    section("s2", "Is the court ready?", 40),
    section("s3", "The court rose.", 70),
  ];
  const court = searchPattern("court") as RegExp;
  const anchorOf = (segments: TranscriptSegment[], place: number) => {
    const index = indexDay("day-1", segments);
    return anchorAt(index, searchDay(index, court), place);
  };
  const placeIn = (segments: TranscriptSegment[], anchor: ResultAnchor) => {
    const index = indexDay("day-1", segments);
    return placeOfAnchor(index, searchDay(index, court), anchor);
  };
  const taken = { kind: "announcement" as const, words: undefined };

  it.each([
    ["shorter", "Court."],
    ["longer", "Good morning, the court will now sit."],
  ])("is found in its section when a section before it is made %s", (_, text) => {
    expect(
      placeIn([section("s1", text, 10), day[1], day[2]], anchorOf(day, 1))
    ).toEqual({ place: 1, found: true });
  });

  it.each([
    ["all of its word", "Is the panel ready?"],
    ["the end of its word", "Is the count ready?"],
  ])("is gone once %s is edited, and gives the matches either side of it", (_, text) => {
    expect(
      placeIn([day[0], section("s2", text, 40), day[2]], anchorOf(day, 1))
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  it.each([
    ["before", "Is the court ready? The court is."],
    ["after", "Good morning, everyone. Is the court ready?"],
  ])("is found once its own section is edited %s it", (_, text) => {
    // Cutting the greeting moves s2's first "court" back by 24, past where its
    // second now is.
    const greeted = section(
      "s2",
      "Good morning, everyone. Is the court ready? The court is.",
      40
    );

    expect(
      placeIn(
        [day[0], section("s2", text, 40), day[2]],
        anchorOf([day[0], greeted, day[2]], 1)
      )
    ).toEqual({ place: 1, found: true });
  });

  it("is found once a word is put just before it", () => {
    expect(
      placeIn(
        [day[0], section("s2", "Is the high court ready?", 40), day[2]],
        anchorOf(day, 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is found in the words left once a repeat of them after it is cut, as the text either side of it is as it was", () => {
    const repeated = section("s2", "The court rose. The court rose.", 40);

    expect(
      placeIn(
        [day[0], section("s2", "The court rose.", 40), day[2]],
        anchorOf([day[0], repeated, day[2]], 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is gone once its words or a repeat of them before it are cut, as either could be the words left, with Next and Previous on them", () => {
    const repeated = section("s2", "The court rose. The court rose.", 40);

    expect(
      placeIn(
        [day[0], section("s2", "The court rose.", 40), day[2]],
        anchorOf([day[0], repeated, day[2]], 2)
      )
    ).toEqual({ found: false, next: 1, previous: 1 });
  });

  it("is found in the words left once a repeat of them is cut, though the case of their first word changes too", () => {
    const repeated = section("s2", "The court rose. The court rose.", 40);

    expect(
      placeIn(
        [day[0], section("s2", "the court rose.", 40), day[2]],
        anchorOf([day[0], repeated, day[2]], 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  describe("once a word that starts as it does is put in or taken out just before it", () => {
    const crown = section("s2", "Is the crown court ready?", 40);

    it("is found when the word is put in", () => {
      expect(placeIn([day[0], crown, day[2]], anchorOf(day, 1))).toEqual({
        found: true,
        place: 1,
      });
    });

    it("is found when the word is taken out", () => {
      expect(placeIn(day, anchorOf([day[0], crown, day[2]], 1))).toEqual({
        found: true,
        place: 1,
      });
    });
  });

  describe("once a sentence that starts as its own does is put in or taken out beside it", () => {
    const ready = section("s2", "Court is ready.", 40);
    const rose = section("s2", "Court rose. Court is ready.", 40);

    it("is found after the sentence put before it", () => {
      expect(
        placeIn([day[0], rose, day[2]], anchorOf([day[0], ready, day[2]], 1))
      ).toEqual({ found: true, place: 2 });
    });

    it("is found once the sentence before it is taken out", () => {
      expect(
        placeIn([day[0], ready, day[2]], anchorOf([day[0], rose, day[2]], 2))
      ).toEqual({ found: true, place: 1 });
    });

    it("is gone once the sentence it starts is taken out, with Next and Previous passing no result", () => {
      expect(
        placeIn([day[0], ready, day[2]], anchorOf([day[0], rose, day[2]], 1))
      ).toEqual({ found: false, next: 1, previous: 0 });
    });

    it("is found after a sentence put before it within its section", () => {
      const was = section("s2", "Yes. Court is ready.", 40);
      const now = section("s2", "Yes. Court rose. Court is ready.", 40);

      expect(
        placeIn([day[0], now, day[2]], anchorOf([day[0], was, day[2]], 1))
      ).toEqual({ found: true, place: 2 });
    });
  });

  it("is found after words put before it at the start of its section", () => {
    expect(
      placeIn(
        [day[0], section("s2", "court rose and court sat", 40), day[2]],
        anchorOf([day[0], section("s2", "court sat", 40), day[2]], 1)
      )
    ).toEqual({ found: true, place: 2 });
  });

  it("is found where it was, as its capital shows, once words that end with its word are put after it", () => {
    expect(
      placeIn(
        [day[0], section("s2", "Court rose and court sat", 40), day[2]],
        anchorOf([day[0], section("s2", "Court sat", 40), day[2]], 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is found where it was, as its capital shows, once its words are put again after it", () => {
    expect(
      placeIn(
        [
          day[0],
          section("s2", "Yes. The court, the court, I agree.", 40),
          day[2],
        ],
        anchorOf(
          [day[0], section("s2", "Yes. The court, I agree.", 40), day[2]],
          1
        )
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is found in the word it starts once a word it matches is put before that", () => {
    expect(
      placeIn(
        [
          day[0],
          section("s2", "Back to the court, the courtroom.", 40),
          day[2],
        ],
        anchorOf(
          [day[0], section("s2", "Back to the courtroom.", 40), day[2]],
          1
        )
      )
    ).toEqual({ found: true, place: 2 });
  });

  it("is gone once the same word is put just before or after it, as it could be either, with Next and Previous on the two", () => {
    expect(
      placeIn(
        [day[0], section("s2", "Is the court court ready?", 40), day[2]],
        anchorOf(day, 1)
      )
    ).toEqual({ found: false, next: 1, previous: 2 });
  });

  it("is gone once one save puts a sentence that starts as its own does before it and changes its own, with Next and Previous passing no result", () => {
    expect(
      placeIn(
        [day[0], section("s2", "Court rose. Court is ready now.", 40), day[2]],
        anchorOf([day[0], section("s2", "Court is ready.", 40), day[2]], 1)
      )
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  it("is gone once one save puts a sentence like its own before it and changes its own further on, with Next and Previous passing no result", () => {
    expect(
      placeIn(
        [
          day[0],
          section(
            "s2",
            "The court will be late. The court will be ready now.",
            40
          ),
          day[2],
        ],
        anchorOf(
          [day[0], section("s2", "The court will be ready.", 40), day[2]],
          1
        )
      )
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  it("is gone once one save changes the start of its sentence and puts a sentence like its own after it, with Next and Previous passing no result", () => {
    expect(
      placeIn(
        [
          day[0],
          section("s2", "So now the court. Then the court.", 40),
          day[2],
        ],
        anchorOf([day[0], section("s2", "Now the court.", 40), day[2]], 1)
      )
    ).toEqual({ found: false, next: 2, previous: 1 });
  });

  it("is found where it was once one save makes what follows it a sentence with its word followed by other words", () => {
    expect(
      placeIn(
        [
          day[0],
          section("s2", "The court rose. The court said so.", 40),
          day[2],
        ],
        anchorOf([day[0], section("s2", "The court sat today.", 40), day[2]], 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is found as far from the end once one save makes what comes before it a sentence with its word after other words", () => {
    expect(
      placeIn(
        [
          day[0],
          section("s2", "Monday the court said. Then the court sat.", 40),
          day[2],
        ],
        anchorOf([day[0], section("s2", "Today the court sat.", 40), day[2]], 1)
      )
    ).toEqual({ found: true, place: 2 });
  });

  it("is found where it was once one save puts what followed it further on, as the match the save puts in is not followed by it", () => {
    expect(
      placeIn(
        [
          day[0],
          section(
            "s2",
            "The court sat, rose at ten, and the court ran late.",
            40
          ),
          day[2],
        ],
        anchorOf(
          [day[0], section("s2", "The court rose at ten.", 40), day[2]],
          1
        )
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is found as far from the end once one save puts what came before it further back, as the match the save puts in does not come after it", () => {
    expect(
      placeIn(
        [
          day[0],
          section(
            "s2",
            "At nine the court sat, then late at ten, the jury sat; the court rose.",
            40
          ),
          day[2],
        ],
        anchorOf(
          [day[0], section("s2", "Late at ten, the court rose.", 40), day[2]],
          1
        )
      )
    ).toEqual({ found: true, place: 2 });
  });

  it("is found where it was once a sentence like its own is put after the end of its section, as all that followed it still does", () => {
    expect(
      placeIn(
        [
          day[0],
          section("s2", "The court sat, the court sat down", 40),
          day[2],
        ],
        anchorOf([day[0], section("s2", "The court sat", 40), day[2]], 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is found as far from the end once a sentence like its own is put before the start of its section, as all that came before it still does", () => {
    expect(
      placeIn(
        [day[0], section("s2", "So the court sat. The court sat", 40), day[2]],
        anchorOf([day[0], section("s2", "The court sat", 40), day[2]], 1)
      )
    ).toEqual({ found: true, place: 2 });
  });

  it("is gone once one save changes the text before it and puts that text and a match after it, with Next and Previous passing no result", () => {
    expect(
      placeIn(
        [day[0], section("s2", "Now ready for court, then court.", 40), day[2]],
        anchorOf([day[0], section("s2", "Ready for court.", 40), day[2]], 1)
      )
    ).toEqual({ found: false, next: 2, previous: 1 });
  });

  it("is gone once a letter is put just before it, with Next and Previous either side of where it was", () => {
    expect(
      placeIn(
        [day[0], section("s2", "Is the xcourt ready?", 40), day[2]],
        anchorOf(day, 1)
      )
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  it("is found once a letter is put just after it", () => {
    expect(
      placeIn(
        [day[0], section("s2", "Is the courts ready?", 40), day[2]],
        anchorOf(day, 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  it.each([
    ["put in", "Court is ready.", "The court is ready."],
    ["taken out", "The court is ready.", "Court is ready."],
  ])("is found once words are %s before it at the start of its section", (_, was, now) => {
    expect(
      placeIn(
        [day[0], section("s2", now, 40), day[2]],
        anchorOf([day[0], section("s2", was, 40), day[2]], 1)
      )
    ).toEqual({ found: true, place: 1 });
  });

  it("is gone once the repeats either side of it are cut, with Next and Previous passing no result", () => {
    const repeated = section("s2", "The court, the court, the court.", 40);

    expect(
      placeIn(
        [day[0], section("s2", "The court.", 40), day[2]],
        anchorOf([day[0], repeated, day[2]], 2)
      )
    ).toEqual({ found: false, next: 1, previous: 1 });
  });

  it("is gone once an edit just after the match before it takes it away, and Next does not go back to that match", () => {
    const twice = section("s2", "The court and the court staff.", 40);

    expect(
      placeIn(
        [day[0], section("s2", "The courtroom staff.", 40), day[2]],
        anchorOf([day[0], twice, day[2]], 2)
      )
    ).toEqual({ found: false, next: 2, previous: 1 });
  });

  it("is found once the spaces within it are changed", () => {
    const theCourt = searchPattern("the court") as RegExp;
    const spaced = indexDay("day-1", [
      section("s1", "So the  court rose.", 10, { words: undefined }),
    ]);
    const edited = indexDay("day-1", [
      section("s1", "So the court rose.", 10, { words: undefined }),
    ]);

    expect(
      placeOfAnchor(
        edited,
        searchDay(edited, theCourt),
        anchorAt(spaced, searchDay(spaced, theCourt), 0)
      )
    ).toEqual({ found: true, place: 0 });
  });

  describe("once one edit changes its section either side of it", () => {
    const said = section(
      "s2",
      "Mister Smith said the court, the court will sit now.",
      40
    );

    it("is found among as many matches as the edit takes in", () => {
      const edited = section(
        "s2",
        "Mr Smith said the court, the court will sit presently.",
        40
      );

      expect(
        placeIn([day[0], edited, day[2]], anchorOf([day[0], said, day[2]], 2))
      ).toEqual({ found: true, place: 2 });
    });

    it("gives the first and last matches in the edit for Next and Previous when none has the same text either side", () => {
      const edited = section(
        "s2",
        "Mr Smith said the court is to sit presently.",
        40
      );

      expect(
        placeIn([day[0], edited, day[2]], anchorOf([day[0], said, day[2]], 2))
      ).toEqual({ found: false, next: 1, previous: 1 });
    });

    const met = section(
      "s2",
      "The judge met the court and the court rose.",
      40
    );

    it("is found by the text either side of it, not by how many matches come before it", () => {
      const edited = section(
        "s2",
        "The court met the court and the judge rose.",
        40
      );

      expect(
        placeIn([day[0], edited, day[2]], anchorOf([day[0], met, day[2]], 1))
      ).toEqual({ found: true, place: 2 });
    });

    it("is found within the edit though the same words follow the edit", () => {
      const session = section(
        "s2",
        "Good morning, the court is in session. Yes, the court is in recess.",
        40
      );
      const edited = section(
        "s2",
        "Morning, the court is in session. Now, the court is in recess.",
        40
      );

      expect(
        placeIn(
          [day[0], edited, day[2]],
          anchorOf([day[0], session, day[2]], 1)
        )
      ).toEqual({ found: true, place: 1 });
    });

    it("is gone once more than one match in the edit has the same text either side", () => {
      const edited = section(
        "s2",
        "So the court and the court and the jury rose.",
        40
      );

      expect(
        placeIn([day[0], edited, day[2]], anchorOf([day[0], met, day[2]], 1))
      ).toEqual({ found: false, next: 1, previous: 2 });
    });
  });

  it("is not taken to be the same words after it once its section is taken out", () => {
    const repeated = [day[0], day[1], section("s3", "Is the court ready?", 70)];
    const announcement = section("s2", "Is the court ready?", 40, {
      kind: "announcement",
      words: undefined,
    });

    expect(
      placeIn([day[0], announcement, repeated[2]], anchorOf(repeated, 1))
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  it("gives the day's first match once its section, the first, is taken out", () => {
    const announcement = section("s1", "The court will sit.", 10, {
      kind: "announcement",
      words: undefined,
    });

    expect(placeIn([announcement, day[1], day[2]], anchorOf(day, 0))).toEqual({
      found: false,
      next: 0,
      previous: -1,
    });
  });

  it("gives the place after the day's matches once it and every section after it are taken out", () => {
    expect(
      placeIn(
        [
          day[0],
          section("s2", "Is the court ready?", 40, taken),
          section("s3", "The court rose.", 70, taken),
        ],
        anchorOf(day, 1)
      )
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  describe("once it and a section next to it are taken out", () => {
    it("gives the day's first match when the section before it is the one", () => {
      const started = [
        section("s0", "Recording has started.", 0),
        day[1],
        day[2],
        section("s4", "The court will sit.", 90),
      ];

      expect(
        placeIn(
          [
            section("s0", "Recording has started.", 0, taken),
            section("s2", "Is the court ready?", 40, taken),
            day[2],
            started[3],
          ],
          anchorOf(started, 0)
        )
      ).toEqual({ found: false, next: 0, previous: -1 });
    });

    it("gives the places after and before the day's matches when the section after it is the one", () => {
      const stopped = [day[0], day[1], section("s3", "Recording stopped.", 70)];

      expect(
        placeIn(
          [
            section("s1", "The court will sit, and the court will rise.", 10),
            section("s2", "Is the court ready?", 40, taken),
            section("s3", "Recording stopped.", 70, taken),
          ],
          anchorOf(stopped, 1)
        )
      ).toEqual({ found: false, next: 2, previous: 1 });
    });

    it("is not taken to be the same words in a section after them", () => {
      const joined = [
        section("s1", "Good morning.", 0),
        section("s2", "The court has joined.", 30),
        section("s3", "Recording started.", 60),
        section("s4", "The court has joined.", 90),
        section("s5", "Is the court ready?", 120),
      ];

      expect(
        placeIn(
          [
            joined[0],
            section("s2", "The court has joined.", 30, taken),
            section("s3", "Recording started.", 60, taken),
            joined[3],
            joined[4],
          ],
          anchorOf(joined, 0)
        )
      ).toEqual({ found: false, next: 0, previous: -1 });
    });
  });

  it("goes with Previous to a section searched again before it once its own is taken out", () => {
    const joined = section("a1", "The court has joined.", 20);

    expect(
      placeIn(
        [
          day[0],
          joined,
          section("s2", "Is the court ready?", 40, taken),
          day[2],
        ],
        anchorOf(
          [
            day[0],
            section("a1", "The court has joined.", 20, taken),
            ...day.slice(1),
          ],
          1
        )
      )
    ).toEqual({ found: false, next: 2, previous: 1 });
  });

  it("is not taken to be the same words in a section after it, combined with another, once its own is taken out", () => {
    const joined = [
      section("s1", "Good morning.", 0),
      section("s2", "The court has joined.", 10),
      section("s3", "The court has joined.", 20),
      section("s4", "Recording started.", 30),
    ];

    expect(
      placeIn(
        [
          joined[0],
          section("s2", "The court has joined.", 10, taken),
          section("s34", "The court has joined. Recording started.", 20),
        ],
        anchorOf(joined, 0)
      )
    ).toEqual({ found: false, next: 0, previous: -1 });
  });

  it("is found in the section it was combined into, not in the same words searched again before it", () => {
    const ready = section("a1", "Is the court ready?", 30);
    const yes = section("s2a", "Yes.", 50);

    expect(
      placeIn(
        [
          day[0],
          ready,
          section("s23", "Is this court ready? Yes.", 40),
          day[2],
        ],
        anchorOf(
          [
            day[0],
            section("a1", "Is the court ready?", 30, taken),
            day[1],
            yes,
            day[2],
          ],
          1
        )
      )
    ).toEqual({ found: true, place: 2 });
  });

  it("is found where it was in a section combined with another", () => {
    const combined = [
      section("s12", "The court will sit. Is the court ready?", 10),
      day[2],
    ];

    expect(placeIn(combined, anchorOf(day, 0))).toEqual({
      place: 0,
      found: true,
    });
    expect(placeIn(combined, anchorOf(day, 1))).toEqual({
      place: 1,
      found: true,
    });
  });

  it("gives the place of what followed a section no longer searched, not a match moved to where it was", () => {
    // "court" is as far into this section as into s2, so once s2 is left out
    // it is where s2's was.
    const moved = section("s3", "Is the court sitting?", 70);
    const announcement = section("s2", "Is the court ready?", 40, {
      kind: "announcement",
      words: undefined,
    });

    expect(
      placeIn(
        [day[0], announcement, moved],
        anchorOf([day[0], day[1], moved], 1)
      )
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  describe("once a section before it has changed length", () => {
    // Cutting s0 to "Morning." moves every section after it back by 28.
    const longer = [
      section("s0", "Good morning, everyone, and welcome.", 0),
      ...day,
    ];
    const cut = section("s0", "Morning.", 0);

    it("is found in a section combined with the one after it, or before it", () => {
      const combined = [
        cut,
        section("s12", "The court will sit. Is the court ready?", 10),
        day[2],
      ];

      expect(placeIn(combined, anchorOf(longer, 0))).toEqual({
        place: 0,
        found: true,
      });
      expect(placeIn(combined, anchorOf(longer, 1))).toEqual({
        place: 1,
        found: true,
      });
    });

    it("is found where it was in a section combined with both its neighbours", () => {
      const combined = [
        cut,
        section(
          "s123",
          "The court will sit. Is the court ready? The court rose.",
          10
        ),
      ];

      expect(placeIn(combined, anchorOf(longer, 1))).toEqual({
        place: 1,
        found: true,
      });
    });

    it("gives the place of what followed a section no longer searched", () => {
      const announcement = section("s2", "Is the court ready?", 40, {
        kind: "announcement",
        words: undefined,
      });

      expect(
        placeIn([cut, day[0], announcement, day[2]], anchorOf(longer, 1))
      ).toEqual({ found: false, next: 1, previous: 0 });
    });
  });

  it("is found where it was once both its neighbours are combined with it", () => {
    const combined = [
      section(
        "s123",
        "The court will sit. Is the court ready? The court rose.",
        10
      ),
    ];

    expect(placeIn(combined, anchorOf(day, 1))).toEqual({
      place: 1,
      found: true,
    });
  });

  it("is found in a section combined with both its neighbours, once the sections either side of those are edited too", () => {
    // The first section, edited, has the result's words too: the result is
    // looked for only between the sections either side of the combined one.
    const asked = [
      section("s0", "The court will sit.", 0),
      section("s1", "Good morning.", 10),
      section("s2", "Is the court ready?", 20),
      section("s3", "Yes.", 30),
      section("s4", "The court rose.", 40),
    ];
    const combined = [
      section("s0", "Is the court ready? Yes.", 0),
      section("s123", "Good morning. Is the court ready? Yes.", 10),
      section("s4", "The court rose. Thank you.", 40),
    ];

    expect(placeIn(combined, anchorOf(asked, 1))).toEqual({
      found: true,
      place: 1,
    });
  });

  it("goes on from either end of what a combine changed around it, passing nothing", () => {
    const combined = [
      section(
        "s12",
        "The court will sit. Is this court ready, or is the court here?",
        10
      ),
      day[2],
    ];

    expect(placeIn(combined, anchorOf(day, 1))).toEqual({
      found: false,
      next: 1,
      previous: 2,
    });
  });

  describe("once its section is combined with the one after it", () => {
    const yes = section("s3", "Yes.", 70);

    it("is found by the text either side of it, with words corrected either side", () => {
      expect(
        placeIn(
          [day[0], section("s23", "So is the court ready? Yes, yes.", 40)],
          anchorOf([day[0], day[1], yes], 1)
        )
      ).toEqual({ found: true, place: 1 });
    });

    it("is found at the start of the combined section though the combine rebuilt the other's text", () => {
      const asked = section("s2", "Court, are you ready?", 40);

      expect(
        placeIn(
          [day[0], section("s23", "Court, are you ready? yes I am", 40)],
          anchorOf([day[0], asked, section("s3", "Yes, I am.", 70)], 1)
        )
      ).toEqual({ found: true, place: 1 });
    });

    it("is not taken to be the same words in the section before the combined one", () => {
      const asked = [
        section("s0", "Good morning.", 0),
        section("s1", "Is the court ready?", 10),
        section("s2", "Is the court ready?", 20),
        section("s3", "The court rose.", 30),
      ];

      expect(
        placeIn(
          [
            asked[0],
            asked[1],
            section("s23", "Is the count ready? The court rose.", 20),
          ],
          anchorOf(asked, 1)
        )
      ).toEqual({ found: false, next: 1, previous: 0 });
    });

    it("gives the places after the day's matches when the combined section is not searched", () => {
      expect(
        placeIn(
          [day[0], section("s23", "Is the court ready? Yes.", 40, taken)],
          anchorOf([day[0], day[1], yes], 1)
        )
      ).toEqual({ found: false, next: 1, previous: 0 });
    });
  });

  it("gives the place of the next section's first match once its own section is cut short", () => {
    // s2's second "court" is further in than all of s2 once it is cut.
    const before = [
      day[0],
      section("s2", "Is the court ready, or will the court rise?", 40),
      section("s3", "Court rose.", 70),
    ];

    expect(
      placeIn(
        [day[0], section("s2", "Agreed.", 40), before[2]],
        anchorOf(before, 2)
      )
    ).toEqual({ found: false, next: 1, previous: 0 });
  });

  it("is gone with its day's last match, and gives the places after and before it", () => {
    expect(
      placeIn(
        [day[0], day[1], section("s3", "The panel rose.", 70)],
        anchorOf(day, 2)
      )
    ).toEqual({ found: false, next: 2, previous: 1 });
  });
});

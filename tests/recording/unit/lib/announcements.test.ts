import { describe, expect, it } from "vitest";
import {
  formatLength,
  heardLines,
  opening,
  rowIdOf,
  runEnd,
  runStart,
  spokenLength,
  timesHeard,
  transcriptRows,
} from "@/lib/recording/announcements";
import { announcements, speech, WORDING } from "../announcement-fixtures";

// DIAAT-458: how a transcript's sections become its rows.

describe("transcriptRows", () => {
  it("leaves a transcript without announcements as it is, each section beside its neighbours", () => {
    const [a, b, c] = [speech("a", 0), speech("b", 5), speech("c", 10)];

    expect(transcriptRows([a, b, c])).toEqual([
      { segment: a, previous: undefined, next: b },
      { segment: b, previous: a, next: c },
      { segment: c, previous: b, next: undefined },
    ]);
  });

  it("folds consecutive announcement sections into one row, whoever the speaker was", () => {
    const first = announcements("part-1", 5, 3, {
      speaker: "Part 1 · Speaker 4",
    });
    const second = announcements("part-2", 50, 2, {
      speaker: "Part 2 · Speaker 0",
    });
    const judge = speech("judge", 90);

    expect(transcriptRows([first, second, judge])).toEqual([
      { announcements: [first, second] },
      { segment: judge, previous: undefined, next: undefined },
    ]);
  });

  it("keeps runs apart when speech comes between them, and combines nothing across a run", () => {
    const [before, after] = [speech("before", 0), speech("after", 60)];
    const [one, two] = [
      announcements("one", 5, 2),
      announcements("two", 70, 1),
    ];

    expect(transcriptRows([before, one, after, two])).toEqual([
      { segment: before, previous: undefined, next: undefined },
      { announcements: [one] },
      { segment: after, previous: undefined, next: undefined },
      { announcements: [two] },
    ]);
  });

  it("treats a section marked as speech as speech", () => {
    const marked = speech("marked", 20, { kind: "speech", text: WORDING });
    const rows = transcriptRows([
      announcements("one", 5, 1),
      marked,
      announcements("two", 35, 1),
    ]);

    expect(rows.map((row) => Object.keys(row)[0])).toEqual([
      "announcements",
      "segment",
      "announcements",
    ]);
  });
});

describe("heardLines", () => {
  it("lists each time a run was heard with its section and its place in it", () => {
    const lines = heardLines([
      announcements("one", 5, 2),
      announcements("two", 50, 1),
    ]);

    expect(
      lines.map((line) => [line.segmentId, line.phraseIndex, line.startTime])
    ).toEqual([
      ["one", 0, 5],
      ["one", 1, 20],
      // A section heard once is marked as a whole.
      ["two", undefined, 50],
    ]);
  });

  it("gives a section that came without its lines one line of its own text", () => {
    const [line] = heardLines([
      announcements("old", 5, 2, {
        repeats: undefined,
        correctedText: "Hold music.",
      }),
    ]);

    expect(line).toEqual({
      segmentId: "old",
      phraseIndex: undefined,
      text: "Hold music.",
      startTime: 5,
      endTime: 23,
      known: true,
    });
  });
});

describe("heardLines of sections that overlap", () => {
  it("lists the times in time order, each still naming its own section and place", () => {
    const lines = heardLines([
      announcements("outlasting", 5, 3),
      announcements("within", 20, 1),
    ]);

    expect(
      lines.map((line) => [line.segmentId, line.phraseIndex, line.startTime])
    ).toEqual([
      ["outlasting", 0, 5],
      ["outlasting", 1, 20],
      ["within", undefined, 20],
      ["outlasting", 2, 35],
    ]);
  });
});

describe("rowIdOf", () => {
  it("is the run's first section for an announcement, and a section's own id otherwise", () => {
    const [first, second, judge, third] = [
      announcements("first", 5, 2),
      announcements("second", 50, 1),
      speech("judge", 90),
      announcements("third", 100, 1),
    ];
    const segments = [first, second, judge, third];

    expect(rowIdOf(segments, first)).toBe("first");
    expect(rowIdOf(segments, second)).toBe("first");
    expect(rowIdOf(segments, judge)).toBe("judge");
    expect(rowIdOf(segments, third)).toBe("third");
  });
});

describe("timesHeard", () => {
  it("adds up the sections' counts, falling back to their lines, then to one", () => {
    expect(
      timesHeard([
        announcements("a", 0, 40),
        announcements("b", 700, 3, { repeatCount: undefined }),
        announcements("c", 800, 2, {
          repeatCount: undefined,
          repeats: undefined,
        }),
      ])
    ).toBe(44);
  });
});

describe("runEnd", () => {
  it("is the latest end in the run, which need not be its last section's", () => {
    const outlasting = announcements("outlasting", 5, 3);
    const within = announcements("within", 20, 1);

    expect(runEnd([outlasting, within])).toBe(38);
    expect(runEnd([within])).toBe(23);
  });
});

describe("runStart", () => {
  it("is the earliest start in the run, which need not be its first section's", () => {
    const later = announcements("later", 30, 1);
    const earlier = announcements("earlier", 20, 1);

    expect(runStart([later, earlier])).toBe(20);
    expect(runStart([later])).toBe(30);
  });
});

describe("opening", () => {
  it("keeps a short text whole, and cuts a long one after its twelfth word", () => {
    const words = Array.from({ length: 13 }, (_, i) => `word${i + 1}`);

    expect(opening(WORDING)).toBe(WORDING);
    expect(opening(words.slice(0, 12).join(" "))).toBe(
      words.slice(0, 12).join(" ")
    );
    expect(opening(words.join(" "))).toBe(`${words.slice(0, 12).join(" ")}…`);
  });
});

describe("lengths", () => {
  it.each([
    [0, "0s", "0 seconds"],
    [1, "1s", "1 second"],
    [45.4, "45s", "45 seconds"],
    [60, "1m 0s", "1 minute"],
    [61, "1m 1s", "1 minute 1 second"],
    [587, "9m 47s", "9 minutes 47 seconds"],
  ])("%d seconds reads as %s and is spoken as %s", (seconds, shown, spoken) => {
    expect(formatLength(seconds)).toBe(shown);
    expect(spokenLength(seconds)).toBe(spoken);
  });
});

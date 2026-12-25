import { describe, expect, it } from "vitest";
import type { TranscriptSegment } from "@/lib/recording/types";
import {
  countWordsToCheck,
  DEFAULT_WORD_THRESHOLD,
  focusedWordIndex,
  indexAfterWord,
  stepWordIndex,
  wordsToCheckIn,
} from "@/lib/recording/words-to-check";

const word = (text: string, confidence: number, at: number) => ({
  text,
  startTime: at,
  endTime: at + 0.5,
  confidence,
});

const segment = (
  id: string,
  confidences: number[],
  extra: Partial<TranscriptSegment> = {}
): TranscriptSegment => {
  const names = confidences.map((_, i) => `w${i}`);
  return {
    id,
    speaker: "Judge",
    speakerColor: "#000",
    text: names.join(" "),
    startTime: 0,
    duration: 5,
    confidence: 0.9,
    words: confidences.map((c, i) => word(names[i], c, i)),
    ...extra,
  };
};

describe("countWordsToCheck", () => {
  it("counts the underlined runs: a run of unsure words in a row is one", () => {
    // w1 and w2 are one run, w4 another.
    const segments = [segment("a", [0.9, 0.3, 0.4, 0.9, 0.2])];
    expect(countWordsToCheck(segments, DEFAULT_WORD_THRESHOLD)).toBe(2);
  });

  it("does not count a word at or above the threshold", () => {
    expect(
      countWordsToCheck([segment("a", [0.65, 0.9])], DEFAULT_WORD_THRESHOLD)
    ).toBe(0);
  });

  it("does not count a passage accepted as it is, or one rewritten as a whole", () => {
    const segments = [
      segment("a", [0.1], { accepted: true }),
      segment("b", [0.1], { correctedText: "Fixed." }),
      segment("c", [0.1]),
    ];
    expect(countWordsToCheck(segments, DEFAULT_WORD_THRESHOLD)).toBe(1);
  });

  it("does not count a word that has been corrected", () => {
    const corrected = segment("a", [0.9, 0.3, 0.9], {
      wordCorrections: [
        {
          startWordIndex: 1,
          endWordIndex: 1,
          text: "fixed",
        } as NonNullable<TranscriptSegment["wordCorrections"]>[number],
      ],
    });
    expect(countWordsToCheck([corrected], DEFAULT_WORD_THRESHOLD)).toBe(0);
  });

  it("does not count automated announcements", () => {
    const announcement = segment("a", [0.1], { kind: "announcement" });
    expect(countWordsToCheck([announcement], DEFAULT_WORD_THRESHOLD)).toBe(0);
  });

  it("does not count a passage with no word data, or no passages", () => {
    const bare = segment("a", [], { words: undefined });
    expect(countWordsToCheck([bare], DEFAULT_WORD_THRESHOLD)).toBe(0);
    expect(countWordsToCheck(undefined, DEFAULT_WORD_THRESHOLD)).toBe(0);
  });

  it("uses the threshold it is given, and does not keep an answer for another", () => {
    const segments = [segment("a", [0.7])];
    expect(countWordsToCheck(segments, 0.65)).toBe(0);
    expect(countWordsToCheck(segments, 0.85)).toBe(1);
    expect(countWordsToCheck(segments, 0.65)).toBe(0);
  });
});

describe("stepWordIndex", () => {
  it("goes to the first on Next and the last on Previous when there is no place yet", () => {
    expect(stepWordIndex(4, -1, 1)).toBe(0);
    expect(stepWordIndex(4, -1, -1)).toBe(3);
  });

  it("moves one and wraps round at either end", () => {
    expect(stepWordIndex(4, 1, 1)).toBe(2);
    expect(stepWordIndex(4, 3, 1)).toBe(0);
    expect(stepWordIndex(4, 0, -1)).toBe(3);
    expect(stepWordIndex(1, 0, 1)).toBe(0);
  });

  it("goes nowhere when there is nothing", () => {
    expect(stepWordIndex(0, -1, 1)).toBeNull();
  });
});

describe("wordsToCheckIn and focusedWordIndex", () => {
  it("finds the underlined runs inside days, in order, and the one holding focus", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <span data-low-confidence id="outside"></span>
      <div data-day-id="d1"><span data-low-confidence id="a"></span><span id="x">no</span></div>
      <div data-day-id="d2"><span data-low-confidence id="b"><button id="inner"></button></span></div>`;
    const words = wordsToCheckIn(root);
    expect(words.map((w) => w.id)).toEqual(["a", "b"]);
    expect(focusedWordIndex(words, root.querySelector("#inner"))).toBe(1);
    expect(focusedWordIndex(words, root.querySelector("#x"))).toBe(-1);
    expect(focusedWordIndex(words, null)).toBe(-1);
  });
});

describe("words in a collapsed day", () => {
  it("are left out of wordsToCheckIn", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div data-day-id="d1"><span data-low-confidence id="a"></span></div>
      <div hidden><div data-day-id="d2"><span data-low-confidence id="b"></span></div></div>`;
    expect(wordsToCheckIn(root).map((w) => w.id)).toEqual(["a"]);
  });
});

describe("indexAfterWord", () => {
  const build = () => {
    const root = document.createElement("div");
    root.innerHTML = `<div data-day-id="d"><span id="a"></span><span id="b"></span><span id="c"></span></div>`;
    document.body.append(root);
    const get = (id: string) => {
      const el = root.querySelector<HTMLElement>(`#${id}`);
      if (!el) throw new Error(`no #${id}`);
      return el;
    };
    return { root, get };
  };

  it("is the first word after one that is still on the page but not in the list", () => {
    const { root, get } = build();
    expect(indexAfterWord([get("a"), get("c")], get("b"), 0)).toBe(1);
    expect(indexAfterWord([get("a"), get("b")], get("c"), 0)).toBe(2);
    root.remove();
  });

  it("uses where the word had been when it has left the page, kept within the list", () => {
    const { root, get } = build();
    const gone = get("b");
    const rest = [get("a"), get("c")];
    gone.remove();
    expect(indexAfterWord(rest, gone, 1)).toBe(1);
    expect(indexAfterWord(rest, gone, 9)).toBe(2);
    expect(indexAfterWord(rest, gone, -3)).toBe(0);
    root.remove();
  });
});

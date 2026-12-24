import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { unsureWordName } from "@/components/recording/transcript/transcript-segment";
import { PassageRow as TranscriptSegment } from "@/components/workspace/transcript/passage-row";
import type { TranscriptSegment as SegmentType } from "@/lib/recording/types";
import "../dom-matchers";

// DIAAT-557 (workspace-7): the passage row of the workspace. This is the live `transcript-segment`
// suite retargeted at it: the actions are in the passage menu (a "More for passage at <time>"
// button), the timestamp is a "Play from <time>" button, confidence reads "N% confidence", and
// Rename speaker is a dialog. What changed is listed in BD-workspace-7-2.

// Radix's radio group (the Rename speaker dialog) measures its items; jsdom has no observer.
class ResizeObserverStub {
  observe() {
    // No-op for jsdom.
  }
  unobserve() {
    // No-op for jsdom.
  }
  disconnect() {
    // No-op for jsdom.
  }
}
beforeAll(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  Element.prototype.hasPointerCapture ??= vi.fn();
  Element.prototype.releasePointerCapture ??= vi.fn();
  Element.prototype.setPointerCapture ??= vi.fn();
  Element.prototype.scrollIntoView ??= vi.fn();
});

const menuButton = () =>
  screen.getByRole("button", { name: /^More for passage at / });
const openMenu = async () => {
  await userEvent.click(menuButton());
  return screen.findByRole("menu");
};
/** Open the passage menu and choose an item (or find it is not there). */
const choose = async (name: string) => {
  await openMenu();
  await userEvent.click(await screen.findByRole("menuitem", { name }));
};
/** Whether the passage menu has the item; false when the passage has no menu at all. */
const menuHas = async (name: string) => {
  if (!screen.queryByRole("button", { name: /^More for passage at / })) {
    return false;
  }
  return (await menuNames()).includes(name);
};
const menuNames = async () => {
  const menu = await openMenu();
  const names = Array.from(menu.querySelectorAll('[role="menuitem"]')).map(
    (el) => el.textContent?.trim()
  );
  await userEvent.keyboard("{Escape}");
  return names;
};

const SEGMENT: SegmentType = {
  id: "s1",
  speaker: "Judge",
  speakerColor: "#6d28d9",
  text: "Good morning. We are on the record.",
  startTime: 0,
  duration: 19,
  confidence: 0.98,
  flaggedForReview: false,
};

describe("TranscriptSegment", () => {
  it("renders speaker name", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(screen.getByText("Judge")).toBeDefined();
  });

  it("renders transcript text", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(
      screen.getByText("Good morning. We are on the record.")
    ).toBeDefined();
  });

  it("renders confidence percentage", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(screen.getByText("98%")).toBeDefined();
  });

  it("renders timestamp", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(screen.getByText("0:00")).toBeDefined();
  });

  it("does not show flagged indicator when not flagged", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(screen.queryByText(/flagged/i)).toBeNull();
  });

  it("shows flagged indicator when flaggedForReview is true", () => {
    render(
      <TranscriptSegment segment={{ ...SEGMENT, flaggedForReview: true }} />
    );
    expect(screen.getByText(/flagged for clerk review/i)).toBeDefined();
  });

  it("rounds a real-world floating point duration instead of showing raw digits", () => {
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, duration: 7.159999999999997 }}
      />
    );
    expect(screen.getByText("7s")).toBeDefined();
    expect(screen.queryByText(/7\.159999/)).toBeNull();
  });

  it("calls onSeek with the segment's start time when the timestamp is clicked", async () => {
    const onSeek = vi.fn();
    const user = userEvent.setup();
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, startTime: 152.6 }}
        onSeek={onSeek}
      />
    );
    await user.click(screen.getByRole("button", { name: "Play from 2:32" }));
    expect(onSeek).toHaveBeenCalledWith(152.6);
  });

  it("does not throw when the timestamp is clicked with no onSeek provided", async () => {
    const user = userEvent.setup();
    render(<TranscriptSegment segment={SEGMENT} />);
    await expect(user.click(screen.getByText("0:00"))).resolves.not.toThrow();
  });

  it("shows the corrected text instead of the original when present", () => {
    render(
      <TranscriptSegment
        segment={{
          ...SEGMENT,
          correctedText: "Good morning, we are on the record.",
        }}
      />
    );
    expect(
      screen.getByText("Good morning, we are on the record.")
    ).toBeDefined();
    expect(
      screen.queryByText("Good morning. We are on the record.")
    ).toBeNull();
  });

  it("shows an Edited badge once a segment has been corrected", () => {
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, correctedText: "Fixed text." }}
      />
    );
    expect(screen.getByText("Edited")).toBeDefined();
  });

  it("does not show an edit button without an onCorrect handler", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(screen.queryByLabelText(/edit section/i)).toBeNull();
  });

  it("lets a user edit and save a correction", async () => {
    const onCorrect = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<TranscriptSegment segment={SEGMENT} onCorrect={onCorrect} />);

    await choose("Edit section");
    const textarea = screen.getByRole("textbox");
    await user.clear(textarea);
    await user.type(textarea, "Corrected wording.");
    await user.click(screen.getByRole("button", { name: /save/i }));

    expect(onCorrect).toHaveBeenCalledWith("Corrected wording.");
  });

  it("cancels editing without calling onCorrect", async () => {
    const onCorrect = vi.fn();
    const user = userEvent.setup();
    render(<TranscriptSegment segment={SEGMENT} onCorrect={onCorrect} />);

    await choose("Edit section");
    await user.click(screen.getByRole("button", { name: /cancel/i }));

    expect(onCorrect).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("does not call onCorrect when the text is unchanged", async () => {
    const onCorrect = vi.fn();
    const user = userEvent.setup();
    render(<TranscriptSegment segment={SEGMENT} onCorrect={onCorrect} />);

    await choose("Edit section");
    await user.click(screen.getByRole("button", { name: /save/i }));

    expect(onCorrect).not.toHaveBeenCalled();
  });

  it("applies active playback highlighting when isActive is true", () => {
    const { container } = render(
      <TranscriptSegment segment={SEGMENT} isActive />
    );
    expect(container.querySelector(".border-l-primary")).not.toBeNull();
  });

  // One lexical word per display-text token in SEGMENT.text ("Good",
  // "morning.", "We", "are", "on", "the", "record.") — Azure's per-word
  // array is always lowercase/unpunctuated ("lexical" form), unlike the
  // phrase-level display text these render against, so these use that
  // form even though the rendered text shows the punctuated tokens above.
  const WORDS: SegmentType["words"] = [
    { text: "good", startTime: 0, endTime: 0.5, confidence: 0.97 },
    { text: "morning", startTime: 0.5, endTime: 1.0, confidence: 0.6 },
    { text: "we", startTime: 1.0, endTime: 1.3, confidence: 0.95 },
    { text: "are", startTime: 1.3, endTime: 1.5, confidence: 0.96 },
    { text: "on", startTime: 1.5, endTime: 1.7, confidence: 0.97 },
    { text: "the", startTime: 1.7, endTime: 1.9, confidence: 0.98 },
    { text: "record", startTime: 1.9, endTime: 2.4, confidence: 0.95 },
  ];

  it("renders word-by-word when word-level data is available", () => {
    render(<TranscriptSegment segment={{ ...SEGMENT, words: WORDS }} />);
    expect(screen.getByText("morning", { exact: false })).toBeDefined();
  });

  function wordsParagraph(container: HTMLElement) {
    const p = Array.from(container.querySelectorAll("p")).find((el) =>
      el.textContent?.includes("Good")
    );
    if (!p) throw new Error("words paragraph not found");
    return p;
  }

  const unsureRuns = (root: HTMLElement) =>
    Array.from(
      root.querySelectorAll("[data-low-confidence]"),
      (el) => el.textContent
    );

  it("highlights a low-confidence word", () => {
    const { container } = render(
      <TranscriptSegment segment={{ ...SEGMENT, words: WORDS }} />
    );
    const lowConfWord = Array.from(
      wordsParagraph(container).querySelectorAll("span")
    ).find(
      (el) =>
        el.textContent?.trim() === "morning." &&
        el.hasAttribute("data-low-confidence")
    );
    expect(lowConfWord).toBeDefined();
  });

  it("ends a low-confidence run at its last word, with the space after it outside", () => {
    const { container } = render(
      <TranscriptSegment segment={{ ...SEGMENT, words: WORDS }} />
    );
    const p = wordsParagraph(container);
    expect(unsureRuns(p)).toEqual(["morning."]);
    expect(p.textContent).toBe("Good morning. We are on the record. ");
  });

  it("marks a match running out of a low-confidence run, the space between included", () => {
    const { container } = render(
      <TranscriptSegment
        segment={{ ...SEGMENT, words: WORDS }}
        searchMarks={{ ranges: [[5, 16]], current: 0 }}
      />
    );
    const p = wordsParagraph(container);
    const marked = Array.from(p.querySelectorAll("mark"), (m) => m.textContent);
    expect(marked).toEqual(["morning.", " ", "We"]);
    expect(unsureRuns(p)).toEqual(["morning."]);
  });

  it("does not flag a high-confidence word as low-confidence", () => {
    const { container } = render(
      <TranscriptSegment segment={{ ...SEGMENT, words: WORDS }} />
    );
    expect(unsureRuns(wordsParagraph(container))).toEqual(["morning."]);
  });

  // DIAAT-235: the highlight threshold was lowered from 0.85 to 0.65 so
  // correct-but-imperfectly-confident common words stop being flagged,
  // while genuinely uncertain words still are.
  it("does not flag a word between the old (0.85) and new (0.65) threshold as low-confidence", () => {
    const wordsWithMidConfidence: SegmentType["words"] = WORDS.map((w) =>
      w.text === "morning" ? { ...w, confidence: 0.75 } : w
    );
    const { container } = render(
      <TranscriptSegment
        segment={{ ...SEGMENT, words: wordsWithMidConfidence }}
      />
    );
    expect(unsureRuns(wordsParagraph(container))).toEqual([]);
  });

  it("still flags a word below the new 0.65 threshold as low-confidence", () => {
    const wordsWithLowConfidence: SegmentType["words"] = WORDS.map((w) =>
      w.text === "morning" ? { ...w, confidence: 0.5 } : w
    );
    const { container } = render(
      <TranscriptSegment
        segment={{ ...SEGMENT, words: wordsWithLowConfidence }}
      />
    );
    const word = Array.from(
      wordsParagraph(container).querySelectorAll("span")
    ).find(
      (el) =>
        el.textContent?.trim() === "morning." &&
        el.hasAttribute("data-low-confidence")
    );
    expect(word).toBeDefined();
  });

  // DIAAT-249: a multi-word DISPLAY token (a compressed reference spanning
  // several lexical words) should not be flagged just because ONE sub-word
  // dipped below the threshold. The token's confidence is now the MEAN of its
  // lexical words, so a lone weak sub-word among confident ones no longer lights
  // the whole token up as a false-positive review highlight.
  it("does not highlight a multi-word token when only one sub-word is weak (DIAAT-249)", () => {
    const segment: SegmentType = {
      ...SEGMENT,
      text: "PA/0475",
      words: [
        { text: "pa", startTime: 0, endTime: 0.5, confidence: 0.95 },
        { text: "slash", startTime: 0.5, endTime: 0.8, confidence: 0.9 },
        { text: "zero", startTime: 0.8, endTime: 1.1, confidence: 0.5 },
        { text: "four", startTime: 1.1, endTime: 1.4, confidence: 0.92 },
        { text: "seven", startTime: 1.4, endTime: 1.7, confidence: 0.88 },
      ],
    };
    const { container } = render(<TranscriptSegment segment={segment} />);
    const token = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "PA/0475"
    );
    // Fail clearly if the token never rendered, rather than passing vacuously
    // on `undefined?.className`.
    expect(token).toBeDefined();
    // mean = (0.95 + 0.9 + 0.5 + 0.92 + 0.88) / 5 = 0.83 > 0.65: not flagged.
    expect(unsureRuns(container)).toEqual([]);
  });

  // DIAAT-235: the per-word highlight cutoff follows the backend-derived
  // threshold (passed as a 0-1 ratio) so highlights stay consistent with the
  // "needs review" list even when ops override the threshold.
  it("respects an explicit lowConfidenceThreshold prop over the default", () => {
    // "morning" is 0.6 — below the default 0.65 (would normally highlight),
    // but a 0.5 override should leave it un-highlighted.
    const wordsMid: SegmentType["words"] = WORDS.map((w) =>
      w.text === "morning" ? { ...w, confidence: 0.6 } : w
    );
    const { container } = render(
      <TranscriptSegment
        segment={{ ...SEGMENT, words: wordsMid }}
        lowConfidenceThreshold={0.5}
      />
    );
    expect(unsureRuns(wordsParagraph(container))).toEqual([]);
  });

  it("highlights the word matching the current playback position", async () => {
    const { container } = render(
      <TranscriptSegment
        segment={{ ...SEGMENT, words: WORDS }}
        isActive
        getCurrentTime={() => 1.2}
      />
    );
    // The highlight is driven by a requestAnimationFrame loop (polling
    // real playback position instead of the coarser timeupdate event),
    // so it needs at least one frame to run before asserting. 1.2s falls
    // within "we"'s 1.0-1.3 range.
    await waitFor(() => {
      const spokenWord = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find((el) => el.textContent?.trim() === "We");
      expect(spokenWord?.className).toContain("bg-primary/30");
    });
  });

  // DIAAT-246: readers can turn the per-word "spoken now" highlight off. When
  // off, the word under the playhead must NOT get the bg-primary/30 highlight;
  // when on (the default), it must.
  describe("sync-highlight toggle", () => {
    it("highlights the spoken word when syncHighlight is on", async () => {
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          isActive
          getCurrentTime={() => 1.2}
          syncHighlight
        />
      );
      await waitFor(() => {
        const spokenWord = Array.from(
          wordsParagraph(container).querySelectorAll("span")
        ).find((el) => el.textContent?.trim() === "We");
        expect(spokenWord?.className).toContain("bg-primary/30");
      });
    });

    it("does not highlight the spoken word when syncHighlight is off", () => {
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          isActive
          getCurrentTime={() => 1.2}
          syncHighlight={false}
        />
      );
      // With syncHighlight off the rAF polling effect short-circuits and
      // isSpoken is forced false, so the highlight can never appear — no async
      // change to wait for, assert synchronously (no arbitrary sleep).
      const spokenWord = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find((el) => el.textContent?.trim() === "We");
      expect(spokenWord?.className ?? "").not.toContain("bg-primary/30");
    });

    it("defaults to on when the prop is omitted", async () => {
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          isActive
          getCurrentTime={() => 1.2}
        />
      );
      await waitFor(() => {
        const spokenWord = Array.from(
          wordsParagraph(container).querySelectorAll("span")
        ).find((el) => el.textContent?.trim() === "We");
        expect(spokenWord?.className).toContain("bg-primary/30");
      });
    });
  });

  it("falls back to plain text once the segment has been corrected, even with word data present", () => {
    render(
      <TranscriptSegment
        segment={{
          ...SEGMENT,
          words: WORDS,
          correctedText: "Good morning, Judge.",
        }}
      />
    );
    expect(screen.getByText("Good morning, Judge.")).toBeDefined();
  });

  describe("low-confidence word-range editing", () => {
    // "morning" (index 1) is the only low-confidence word in WORDS, so it
    // forms its own single-word run.
    it("is clickable when onCorrectRange is provided", () => {
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={vi.fn()}
        />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      expect(run).toBeDefined();
    });

    it("is not interactive when no onCorrectRange handler is provided", () => {
      const { container } = render(
        <TranscriptSegment segment={{ ...SEGMENT, words: WORDS }} />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      expect(run).toBeUndefined();
    });

    it("prevents the default Space action so the page doesn't scroll on activation", () => {
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={vi.fn()}
        />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      const notCancelled = fireEvent.keyDown(run as Element, { key: " " });
      expect(notCancelled).toBe(false);
    });

    it("opens an inline editor pre-filled with just the run's text", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={vi.fn()}
        />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      await user.click(run as Element);

      // Includes the trailing period, since it's part of the display
      // token being edited — a minor trade-off of editing display text
      // rather than the unpunctuated lexical word.
      const input = screen.getByRole("textbox") as HTMLInputElement;
      expect(input.value).toBe("morning.");
    });

    it("saves the run's own word-range, not the whole segment text", async () => {
      const onCorrectRange = vi.fn().mockResolvedValue(undefined);
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={onCorrectRange}
        />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      await user.click(run as Element);

      const input = screen.getByRole("textbox");
      await user.clear(input);
      await user.type(input, "afternoon");
      // The low-confidence edit box confirm button now reads "Accept"
      // (DIAAT-234 review), distinct from the whole-segment "Save".
      await user.click(screen.getByRole("button", { name: "Accept" }));

      // "morning" is word index 1 — only that index is corrected, the
      // untouched words never pass through this callback at all.
      expect(onCorrectRange).toHaveBeenCalledWith(1, 1, "afternoon");
    });

    it("cancels without calling onCorrectRange", async () => {
      const onCorrectRange = vi.fn();
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={onCorrectRange}
        />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      await user.click(run as Element);
      await user.click(screen.getByRole("button", { name: /cancel/i }));

      expect(onCorrectRange).not.toHaveBeenCalled();
      expect(screen.queryByRole("textbox")).toBeNull();
    });

    // Comment 1 (DIAAT-234 review): the low-confidence edit box confirm button
    // reads "Accept" (not "Save"), so it reads as confirming the recognition of
    // an actually-correct word as well as fitting a manual change.
    it("labels the edit box confirm button 'Accept'", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={vi.fn()}
        />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      await user.click(run as Element);

      expect(screen.getByRole("button", { name: "Accept" })).toBeDefined();
      // The old label is gone from the low-confidence edit box.
      expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    });

    // Comment 2 (DIAAT-234 review): the editor is now an in-place popover
    // anchored at the clicked word, not a full paragraph replacement — so the
    // rest of the segment's words stay visible while editing.
    it("keeps the rest of the segment's words visible while the editor is open", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={vi.fn()}
        />
      );
      const run = Array.from(
        wordsParagraph(container).querySelectorAll('[role="button"]')
      ).find((el) => el.textContent?.includes("morning"));
      await user.click(run as Element);

      // The editor is present...
      expect(screen.getByRole("textbox")).toBeDefined();
      // ...and other words from the same segment are STILL rendered (the
      // paragraph was not replaced by a before/input/after form).
      expect(screen.getByText("Good", { exact: false })).toBeDefined();
      expect(screen.getByText("record.", { exact: false })).toBeDefined();
      // The editor sits inside a dialog popover anchored at the word.
      expect(screen.getByRole("dialog")).toBeDefined();
    });
  });

  describe("word_corrections rendering", () => {
    it("keeps other words' confidence highlighting after a phrase is corrected", () => {
      const { container } = render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: WORDS,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
        />
      );
      // The corrected word ("morning" -> "afternoon") should no longer show
      // as low-confidence, but "Good" and "Judge" (untouched, high
      // confidence) must still render as plain words, not collapse to a
      // flat paragraph.
      expect(screen.getByText("afternoon", { exact: false })).toBeDefined();
      const lowConf = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find((el) => el.hasAttribute("data-low-confidence"));
      expect(lowConf).toBeUndefined();
    });

    it("ends a corrected phrase at its last word, with the space after it outside", () => {
      const { container } = render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: WORDS,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
        />
      );
      const p = wordsParagraph(container);
      expect(p.querySelector("[data-corrected]")?.textContent).toBe(
        "afternoon"
      );
      expect(p.textContent).toBe("Good afternoon We are on the record. ");
    });

    it("fills a corrected phrase being spoken inside its underline", async () => {
      const { container } = render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: WORDS,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
          isActive
          getCurrentTime={() => 0.7}
        />
      );
      const corrected = () =>
        wordsParagraph(container).querySelector<HTMLElement>(
          "[data-corrected]"
        );

      await waitFor(() =>
        expect(
          corrected()?.querySelector(".bg-primary\\/30")?.textContent
        ).toBe("afternoon")
      );
      expect(corrected()?.className).not.toContain("bg-primary/30");
    });

    it("prevents the default Space action on the corrected span", () => {
      render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: WORDS,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
          onCorrectRange={vi.fn()}
        />
      );
      const correctedSpan = screen.getByText("afternoon", { exact: false });
      const notCancelled = fireEvent.keyDown(correctedSpan, { key: " " });
      expect(notCancelled).toBe(false);
    });

    it("re-opens the editor pre-filled with the correction's current text", async () => {
      const user = userEvent.setup();
      render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: WORDS,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
          onCorrectRange={vi.fn()}
        />
      );
      await user.click(screen.getByText("afternoon", { exact: false }));
      const input = screen.getByRole("textbox") as HTMLInputElement;
      expect(input.value).toBe("afternoon");
    });

    it("does not fall back to plain text when only word_corrections (no corrected_text) are present", () => {
      render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: WORDS,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
        />
      );
      expect(
        screen.queryByText("Good morning. We are on the record.")
      ).toBeNull();
    });

    it("merges two corrections that land on the same coarse display token instead of duplicating it", () => {
      // A single display token ("ABCD", no internal whitespace) can span
      // several lexical words. Two distinct, non-overlapping lexical
      // corrections landing inside that same span must render as one
      // merged corrected run, not two overlapping/duplicate-keyed ones.
      const denseWords: SegmentType["words"] = [
        { text: "a", startTime: 0, endTime: 0.1, confidence: 0.9 },
        { text: "b", startTime: 0.1, endTime: 0.2, confidence: 0.9 },
        { text: "c", startTime: 0.2, endTime: 0.3, confidence: 0.9 },
        { text: "d", startTime: 0.3, endTime: 0.4, confidence: 0.9 },
      ];
      const { container } = render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            text: "ABCD",
            words: denseWords,
            // Deliberately out of lexical order — the backend's
            // word_corrections array isn't guaranteed sorted, so the merge
            // must still produce "X Y" (not "Y X") by ordering on
            // wordStart rather than array/display order.
            wordCorrections: [
              { startWordIndex: 2, endWordIndex: 2, text: "Y" },
              { startWordIndex: 0, endWordIndex: 0, text: "X" },
            ],
          }}
        />
      );
      const p = container.querySelector("p");
      if (!p) throw new Error("words paragraph not found");
      const correctedSpans = p.querySelectorAll("[data-corrected]");
      expect(correctedSpans).toHaveLength(1);
      expect(correctedSpans[0].textContent?.trim()).toBe("X Y");
    });
  });

  describe("change history", () => {
    const HISTORY: SegmentType["correctionHistory"] = [
      {
        timestamp: "2026-01-01T00:00:00Z",
        kind: "word_range",
        previousText: "Good morning. We are on the record.",
        newText: "Good afternoon. We are on the record.",
        startWordIndex: 1,
        endWordIndex: 1,
      },
    ];

    it("does not show a history item when there is no history", async () => {
      render(<TranscriptSegment segment={SEGMENT} />);
      expect(await menuHas("View edit history")).toBe(false);
    });

    it("shows a history item in the menu and toggles the panel", async () => {
      render(
        <TranscriptSegment
          segment={{ ...SEGMENT, correctionHistory: HISTORY }}
        />
      );
      expect(screen.queryByText(/change history/i)).toBeNull();
      await openMenu();
      const view = screen.getByRole("menuitem", { name: "View edit history" });
      await userEvent.click(view);
      expect(screen.getByText(/change history/i)).toBeDefined();
      await openMenu();
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Hide edit history" })
      );
      expect(screen.queryByText(/change history/i)).toBeNull();
    });

    it("calls onRollbackToHistory with the entry's index", async () => {
      const onRollbackToHistory = vi.fn().mockResolvedValue(undefined);
      const user = userEvent.setup();
      render(
        <TranscriptSegment
          segment={{ ...SEGMENT, correctionHistory: HISTORY }}
          onRollbackToHistory={onRollbackToHistory}
        />
      );
      await choose("View edit history");
      await user.click(
        screen.getByRole("button", { name: /roll back to before this/i })
      );
      expect(onRollbackToHistory).toHaveBeenCalledWith(0);
    });

    it("calls onRollback for a whole-section rollback", async () => {
      const onRollback = vi.fn().mockResolvedValue(undefined);
      const user = userEvent.setup();
      render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            correctedText: "Good afternoon. We are on the record.",
            correctionHistory: HISTORY,
          }}
          onRollback={onRollback}
        />
      );
      await choose("View edit history");
      await user.click(
        screen.getByRole("button", { name: /roll back whole section/i })
      );
      expect(onRollback).toHaveBeenCalled();
    });

    it("highlights the corresponding word range while hovering a history entry", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS, correctionHistory: HISTORY }}
        />
      );
      await choose("View edit history");

      // "morning." is low-confidence, so it sits inside a positioning wrapper
      // and an orange trigger span — the ring highlight lands on the innermost
      // (leaf) token span, so target the one with no nested spans.
      const morningWord = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find(
        (el) =>
          el.textContent?.trim() === "morning." &&
          el.querySelector("span") === null
      );
      expect(morningWord?.className).not.toContain("ring-amber-500");

      const historyItem = screen.getByText(/phrase correction/i).closest("li");
      await user.hover(historyItem as Element);
      expect(morningWord?.className).toContain("ring-amber-500");

      await user.unhover(historyItem as Element);
      expect(morningWord?.className).not.toContain("ring-amber-500");
    });
  });

  describe("accept as-is", () => {
    // An uncorrected segment that has a low-confidence WORD ("morning" @ 0.6 in
    // WORDS, below the 0.65 highlight threshold) — the state in which the
    // accept-all checkmark is offered. (The segment-level average is
    // incidental; what matters is that a word is highlighted.)
    const LOW_CONF: SegmentType = {
      ...SEGMENT,
      confidence: 0.5,
      words: WORDS,
    };

    it("does not show an accept button without an onAccept handler", async () => {
      render(<TranscriptSegment segment={LOW_CONF} />);
      expect(await menuHas("Accept as correct")).toBe(false);
    });

    it("shows an accept button for a low-confidence, uncorrected segment", async () => {
      render(<TranscriptSegment segment={LOW_CONF} onAccept={vi.fn()} />);
      expect(await menuHas("Accept as correct")).toBe(true);
    });

    it("offers accept for a high-average segment that still has low-confidence words", async () => {
      // Regression (DIAAT-229): the segment-level average is high (98%) but a
      // word ("morning" @ 0.6) is highlighted low-confidence. The accept-all
      // checkmark must still be offered so those highlights can be cleared —
      // previously it was hidden because the gate used the 85% segment average.
      render(
        <TranscriptSegment
          segment={{ ...SEGMENT, confidence: 0.98, words: WORDS }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(true);
    });

    it("offers accept when the segment-level confidence is unknown but a word is low-confidence", async () => {
      render(
        <TranscriptSegment
          segment={{ ...SEGMENT, confidence: undefined, words: WORDS }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(true);
    });

    it("does not offer accept when no words are highlighted, even at a low segment average", async () => {
      // All words above the 0.65 threshold -> nothing highlighted -> nothing to
      // accept, regardless of the (low) segment-level average.
      const cleanWords = WORDS.map((w) => ({ ...w, confidence: 0.9 }));
      render(
        <TranscriptSegment
          segment={{ ...SEGMENT, confidence: 0.5, words: cleanWords }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(false);
    });

    // DIAAT-249 consistency (Copilot review on PR #64): the checkmark is
    // derived from the same display-token runs the transcript renders, whose
    // confidence is the MEAN across the token's lexical words — not raw
    // per-word confidence. A compressed multi-word token ("PA/0475") with one
    // weak sub-word ("zero" @0.5) but a mean ABOVE threshold shows NO orange
    // highlight, so there's nothing to accept and the checkmark stays hidden.
    it("does not offer accept when a low sub-word's display-token mean is above threshold (DIAAT-249)", async () => {
      render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            text: "PA/0475",
            words: [
              { text: "pa", startTime: 0, endTime: 0.5, confidence: 0.95 },
              { text: "slash", startTime: 0.5, endTime: 0.8, confidence: 0.9 },
              { text: "zero", startTime: 0.8, endTime: 1.1, confidence: 0.5 },
              { text: "four", startTime: 1.1, endTime: 1.4, confidence: 0.92 },
              { text: "seven", startTime: 1.4, endTime: 1.7, confidence: 0.88 },
            ],
          }}
          onAccept={vi.fn()}
        />
      );
      // mean = (0.95 + 0.9 + 0.5 + 0.92 + 0.88) / 5 = 0.83 > 0.65: not flagged,
      // so no orange run and no accept checkmark.
      expect(await menuHas("Accept as correct")).toBe(false);
    });

    it("does not offer accept for a phrase-only segment with no per-word data", async () => {
      // No words array -> no per-word highlights -> nothing to accept.
      render(
        <TranscriptSegment
          segment={{ ...SEGMENT, confidence: 0.5 }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(false);
    });

    it("does not offer accept once the whole segment has been rewritten (correctedText)", async () => {
      render(
        <TranscriptSegment
          segment={{ ...LOW_CONF, correctedText: "fixed text" }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(false);
    });

    // DIAAT-229 follow-up: correcting ONE low-confidence word must NOT hide the
    // accept-all checkmark while another low-confidence word is still
    // un-reviewed. Two low-confidence words ("morning" @0.6 idx 1, "record"
    // @0.4 idx 6); a word-correction covers only "morning", so "record" remains
    // an orange highlight to clear -> the checkmark stays offered.
    it("still offers accept when a correction leaves another low-confidence word un-reviewed", async () => {
      const twoLowConf = WORDS.map((w) =>
        w.text === "record" ? { ...w, confidence: 0.4 } : w
      );
      render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: twoLowConf,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(true);
    });

    // DIAAT-229 follow-up: once the ONLY low-confidence word has been covered by
    // a word-correction there are no orange highlights left, so there's nothing
    // to bulk-accept and the checkmark is hidden. ("morning" idx 1 is the sole
    // sub-threshold word in WORDS, and the correction covers exactly it.)
    it("does not offer accept when the only low-confidence word has been corrected", async () => {
      render(
        <TranscriptSegment
          segment={{
            ...SEGMENT,
            words: WORDS,
            wordCorrections: [
              { startWordIndex: 1, endWordIndex: 1, text: "afternoon" },
            ],
          }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(false);
    });

    it("does not offer accept once the segment has already been accepted", async () => {
      render(
        <TranscriptSegment
          segment={{ ...LOW_CONF, accepted: true }}
          onAccept={vi.fn()}
        />
      );
      expect(await menuHas("Accept as correct")).toBe(false);
    });

    it("calls onAccept when the accept button is clicked", async () => {
      const onAccept = vi.fn().mockResolvedValue(undefined);
      render(<TranscriptSegment segment={LOW_CONF} onAccept={onAccept} />);
      await choose("Accept as correct");
      expect(onAccept).toHaveBeenCalledTimes(1);
    });

    it("shows an Accepted badge and clears low-confidence highlighting once accepted", () => {
      const { container } = render(
        <TranscriptSegment
          segment={{ ...LOW_CONF, accepted: true }}
          onAccept={vi.fn()}
        />
      );
      expect(screen.getByText(/^Accepted$/)).toBeDefined();
      // "morning." was the low-confidence word — after accepting it must no
      // longer carry the orange highlight, without its text being altered.
      const morningWord = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find((el) => el.textContent?.trim() === "morning.");
      expect(morningWord).toBeDefined();
      expect(unsureRuns(wordsParagraph(container))).toEqual([]);
    });

    it("still highlights low-confidence words before acceptance", () => {
      const { container } = render(
        <TranscriptSegment segment={LOW_CONF} onAccept={vi.fn()} />
      );
      const morningWord = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find(
        (el) =>
          el.textContent?.trim() === "morning." &&
          el.hasAttribute("data-low-confidence")
      );
      expect(morningWord).toBeDefined();
    });
  });

  describe("low-confidence hover popup (DIAAT-233)", () => {
    // "morning" (index 1, confidence 0.6) is the low-confidence word.
    // The alternatives group covers the whole phrase and offers one
    // alternate reading beyond the top choice.
    const WITH_ALTERNATIVES: SegmentType = {
      ...SEGMENT,
      words: WORDS,
      alternatives: [
        {
          startWordIndex: 0,
          endWordIndex: 6,
          candidates: [
            { text: "Good morning. We are on the record." },
            { text: "Good mourning. We are on the record.", confidence: 0.48 },
          ],
        },
      ],
    };

    function lowConfidenceRun(container: HTMLElement) {
      const run = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find(
        (el) =>
          el.hasAttribute("data-low-confidence") &&
          el.textContent?.includes("morning")
      );
      if (!run) throw new Error("low-confidence run not found");
      return run;
    }

    it("does not render the popup until the word is hovered", () => {
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      expect(container.querySelector('[role="tooltip"]')).toBeNull();
    });

    it("shows the word's confidence score on hover", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      await user.hover(lowConfidenceRun(container));
      const popup = screen.getByRole("tooltip");
      expect(popup.textContent).toMatch(/60%/);
    });

    it("shows alternate readings Azure also heard on hover", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      await user.hover(lowConfidenceRun(container));
      expect(screen.getByText(/azure also heard/i)).toBeDefined();
      expect(screen.getByText(/Good mourning/)).toBeDefined();
      expect(screen.getByText("48%")).toBeDefined();
    });

    it("dismisses the popup cleanly on mouse-out", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      const run = lowConfidenceRun(container);
      await user.hover(run);
      expect(screen.getByRole("tooltip")).toBeDefined();
      await user.unhover(run);
      expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("degrades gracefully when the word has no alternative data", async () => {
      const user = userEvent.setup();
      // WORDS has per-word confidence but no alternatives at all.
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={vi.fn()}
        />
      );
      await user.hover(lowConfidenceRun(container));
      const popup = screen.getByRole("tooltip");
      // Still shows the confidence and a short explanation, not an empty popup.
      expect(popup.textContent).toMatch(/60%/);
      expect(
        screen.getByText(
          /suggested no alternative readings\. check the underlined text/i
        )
      ).toBeDefined();
      expect(screen.queryByText(/azure also heard/i)).toBeNull();
    });

    it("takes no action on hover — the inline editor never opens", async () => {
      const onCorrectRange = vi.fn();
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={onCorrectRange}
        />
      );
      await user.hover(lowConfidenceRun(container));
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(onCorrectRange).not.toHaveBeenCalled();
    });

    it("opens the resolve menu on click (DIAAT-234), from which Edit is reachable", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      const run = lowConfidenceRun(container);
      await user.hover(run);
      // With alternatives present, click now opens the resolve menu rather
      // than the inline editor directly. The editor is one step away via Edit.
      await user.click(run);
      expect(screen.queryByRole("textbox")).toBeNull();
      await user.click(screen.getByRole("menuitem", { name: /edit/i }));
      expect(screen.getByRole("textbox")).toBeDefined();
    });

    it("shows the popup on keyboard focus and links it via aria-describedby", () => {
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      const run = lowConfidenceRun(container);
      fireEvent.focus(run);
      const popup = screen.getByRole("tooltip");
      // The focused element describes itself with the popup, and focus stays
      // on the run itself — the popup is not focusable, so it can't trap focus.
      expect(run.getAttribute("aria-describedby")).toBe(popup.id);
      expect(popup.querySelector("[tabindex]")).toBeNull();
      fireEvent.blur(run);
      expect(screen.queryByRole("tooltip")).toBeNull();
    });
  });

  describe("click-to-resolve menu (DIAAT-234)", () => {
    // "morning" (index 1, confidence 0.6) is the low-confidence word. The
    // alternatives group covers the whole phrase (words 0-6) and offers one
    // alternate reading beyond the top choice.
    const WITH_ALTERNATIVES: SegmentType = {
      ...SEGMENT,
      words: WORDS,
      alternatives: [
        {
          startWordIndex: 0,
          endWordIndex: 6,
          candidates: [
            { text: "Good morning. We are on the record." },
            { text: "Good mourning. We are on the record.", confidence: 0.48 },
          ],
        },
      ],
    };

    function lowConfidenceRun(container: HTMLElement) {
      const run = Array.from(
        wordsParagraph(container).querySelectorAll("span")
      ).find(
        (el) =>
          el.hasAttribute("data-low-confidence") &&
          el.textContent?.includes("morning")
      );
      if (!run) throw new Error("low-confidence run not found");
      return run;
    }

    it("opens a menu with Edit and Suggested options on click", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      await user.click(lowConfidenceRun(container));
      expect(screen.getByRole("menu", { name: /resolve/i })).toBeDefined();
      expect(screen.getByRole("menuitem", { name: /edit/i })).toBeDefined();
      expect(
        screen.getByRole("menuitem", { name: /suggested/i })
      ).toBeDefined();
    });

    it("offers Listen, which plays from the start of the word and closes the menu (S-3.4)", async () => {
      const user = userEvent.setup();
      const onSeek = vi.fn();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
          onSeek={onSeek}
        />
      );
      const run = lowConfidenceRun(container);
      await user.click(run);
      const items = screen
        .getAllByRole("menuitem")
        .map((item) => item.textContent?.trim());
      expect(items).toEqual(["Edit", "Listen", "Suggested"]);
      await user.click(screen.getByRole("menuitem", { name: "Listen" }));
      expect(onSeek).toHaveBeenCalledTimes(1);
      expect(onSeek).toHaveBeenCalledWith(WORDS[1].startTime);
      expect(screen.queryByRole("menu", { name: /resolve/i })).toBeNull();
      expect(run).toHaveFocus();
    });

    it("has no Listen when the audio cannot be played", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      await user.click(lowConfidenceRun(container));
      expect(screen.queryByRole("menuitem", { name: "Listen" })).toBeNull();
    });

    it("toggles the menu closed when the highlighted word is clicked again", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      const run = lowConfidenceRun(container);
      await user.click(run);
      expect(screen.getByRole("menu", { name: /resolve/i })).toBeDefined();
      // Clicking the same word again closes it (a toggle), rather than the
      // outside-click churning it closed-then-open.
      await user.click(run);
      expect(screen.queryByRole("menu", { name: /resolve/i })).toBeNull();
    });

    it("Edit from the menu opens the inline editor pre-filled with the run's text", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      await user.click(lowConfidenceRun(container));
      await user.click(screen.getByRole("menuitem", { name: /edit/i }));
      const input = screen.getByRole("textbox") as HTMLInputElement;
      expect(input.value).toBe("morning.");
    });

    it("lists suggested candidates in Azure's order, never re-sorted by confidence", async () => {
      const user = userEvent.setup();
      // candidates[1:] are, in Azure order, a lower-confidence reading first
      // then a higher-confidence one — a re-sort would flip them.
      const segment: SegmentType = {
        ...SEGMENT,
        words: WORDS,
        alternatives: [
          {
            startWordIndex: 0,
            endWordIndex: 6,
            candidates: [
              { text: "top reading" },
              { text: "first alternate", confidence: 0.3 },
              { text: "second alternate", confidence: 0.7 },
            ],
          },
        ],
      };
      const { container } = render(
        <TranscriptSegment segment={segment} onCorrectRange={vi.fn()} />
      );
      await user.click(lowConfidenceRun(container));
      await user.click(screen.getByRole("menuitem", { name: /suggested/i }));

      const suggestions = screen
        .getByRole("menu", { name: /suggested alternatives/i })
        .querySelectorAll('[role="menuitem"]');
      const texts = Array.from(suggestions).map((el) => el.textContent ?? "");
      expect(texts[0]).toContain("first alternate");
      expect(texts[1]).toContain("second alternate");
      // The current top reading (candidates[0]) is never offered as an option.
      expect(texts.some((t) => t.includes("top reading"))).toBe(false);
    });

    it("applies a chosen candidate as a word-range correction over the phrase range", async () => {
      const onCorrectRange = vi.fn().mockResolvedValue(undefined);
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={onCorrectRange}
        />
      );
      await user.click(lowConfidenceRun(container));
      await user.click(screen.getByRole("menuitem", { name: /suggested/i }));
      await user.click(
        screen.getByRole("menuitem", { name: /good mourning/i })
      );

      // The phrase group covers words 0-6, and the whole alternate reading is
      // applied over that range — exactly as typing it into the editor would.
      expect(onCorrectRange).toHaveBeenCalledWith(
        0,
        6,
        "Good mourning. We are on the record."
      );
    });

    it("skips the menu and opens Edit directly when the word has no alternatives", async () => {
      const user = userEvent.setup();
      // WORDS has per-word confidence but no alternatives at all.
      const { container } = render(
        <TranscriptSegment
          segment={{ ...SEGMENT, words: WORDS }}
          onCorrectRange={vi.fn()}
        />
      );
      await user.click(lowConfidenceRun(container));
      // No resolve menu — straight to the inline editor, preserving today's
      // behaviour (scoped by name so it's specific to the resolve menu).
      expect(screen.queryByRole("menu", { name: /resolve/i })).toBeNull();
      const input = screen.getByRole("textbox") as HTMLInputElement;
      expect(input.value).toBe("morning.");
    });

    it("does not open a resolve menu on another word while a correction is being applied", async () => {
      const user = userEvent.setup();
      // Two non-adjacent low-confidence words ("bravo" idx 1, "delta" idx 3),
      // both covered by one alternatives group, so each is its own clickable
      // low-confidence run with a Suggested option.
      const twoLowConf: SegmentType = {
        ...SEGMENT,
        text: "alpha bravo charlie delta echo",
        words: [
          { text: "alpha", startTime: 0, endTime: 0.5, confidence: 0.95 },
          { text: "bravo", startTime: 0.5, endTime: 1.0, confidence: 0.3 },
          { text: "charlie", startTime: 1.0, endTime: 1.5, confidence: 0.95 },
          { text: "delta", startTime: 1.5, endTime: 2.0, confidence: 0.3 },
          { text: "echo", startTime: 2.0, endTime: 2.5, confidence: 0.95 },
        ],
        alternatives: [
          {
            startWordIndex: 0,
            endWordIndex: 4,
            candidates: [
              { text: "alpha bravo charlie delta echo" },
              { text: "alpha bravo charlie delta ECHO", confidence: 0.4 },
            ],
          },
        ],
      };
      // A correction that never settles, so applyingCandidate stays true.
      const onCorrectRange = vi.fn(
        () =>
          new Promise<void>(() => {
            // intentionally never resolves
          })
      );
      const { container } = render(
        <TranscriptSegment
          segment={twoLowConf}
          onCorrectRange={onCorrectRange}
        />
      );
      const runFor = (word: string) => {
        const run = Array.from(container.querySelectorAll("span")).find(
          (el) =>
            el.hasAttribute("data-low-confidence") &&
            el.textContent?.trim() === word
        );
        if (!run) throw new Error(`run for ${word} not found`);
        return run;
      };

      await user.click(runFor("bravo"));
      await user.click(screen.getByRole("menuitem", { name: /suggested/i }));
      await user.click(
        screen.getByRole("menuitem", {
          name: /alpha bravo charlie delta ECHO/i,
        })
      );
      expect(onCorrectRange).toHaveBeenCalledTimes(1);

      // Correction still in flight — clicking a different low-confidence word
      // must not open a second resolve menu (concurrent PATCHes unsupported).
      await user.click(runFor("delta"));
      expect(screen.queryByRole("menu", { name: /resolve/i })).toBeNull();
      expect(onCorrectRange).toHaveBeenCalledTimes(1);
    });

    it("focuses the first option on open and moves focus with arrow keys", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      await user.click(lowConfidenceRun(container));
      const editItem = screen.getByRole("menuitem", { name: /edit/i });
      const suggestedItem = screen.getByRole("menuitem", {
        name: /suggested/i,
      });
      // Focus lands inside the menu on the first option, not the trigger word.
      expect(document.activeElement).toBe(editItem);
      await user.keyboard("{ArrowDown}");
      expect(document.activeElement).toBe(suggestedItem);
      // ArrowDown wraps back to the first item from the last.
      await user.keyboard("{ArrowDown}");
      expect(document.activeElement).toBe(editItem);
      await user.keyboard("{ArrowUp}");
      expect(document.activeElement).toBe(suggestedItem);
    });

    it("dismisses the menu on Escape without taking any action", async () => {
      const onCorrectRange = vi.fn();
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={onCorrectRange}
        />
      );
      const run = lowConfidenceRun(container);
      await user.click(run);
      expect(screen.getByRole("menu", { name: /resolve/i })).toBeDefined();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("menu")).toBeNull();
      expect(onCorrectRange).not.toHaveBeenCalled();
      expect(screen.queryByRole("textbox")).toBeNull();
      // Focus returns to the trigger word so the clerk keeps their place.
      expect(document.activeElement).toBe(run);
    });

    it("suppresses the informational hover popup while the resolve menu is open", async () => {
      const user = userEvent.setup();
      const { container } = render(
        <TranscriptSegment
          segment={WITH_ALTERNATIVES}
          onCorrectRange={vi.fn()}
        />
      );
      const run = lowConfidenceRun(container);
      await user.hover(run);
      expect(screen.getByRole("tooltip")).toBeDefined();
      await user.click(run);
      // Menu takes over; the tooltip must not linger overlapping it.
      expect(screen.getByRole("menu", { name: /resolve/i })).toBeDefined();
      expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("suppresses the hover popup on other runs while a resolve menu is open", async () => {
      const user = userEvent.setup();
      // Two low-confidence runs ("bravo", "delta") both covered by alternatives.
      const twoLowConf: SegmentType = {
        ...SEGMENT,
        text: "alpha bravo charlie delta echo",
        words: [
          { text: "alpha", startTime: 0, endTime: 0.5, confidence: 0.95 },
          { text: "bravo", startTime: 0.5, endTime: 1.0, confidence: 0.3 },
          { text: "charlie", startTime: 1.0, endTime: 1.5, confidence: 0.95 },
          { text: "delta", startTime: 1.5, endTime: 2.0, confidence: 0.3 },
          { text: "echo", startTime: 2.0, endTime: 2.5, confidence: 0.95 },
        ],
        alternatives: [
          {
            startWordIndex: 0,
            endWordIndex: 4,
            candidates: [
              { text: "alpha bravo charlie delta echo" },
              { text: "alpha bravo charlie delta ECHO", confidence: 0.4 },
            ],
          },
        ],
      };
      const { container } = render(
        <TranscriptSegment segment={twoLowConf} onCorrectRange={vi.fn()} />
      );
      const runFor = (word: string) => {
        const run = Array.from(container.querySelectorAll("span")).find(
          (el) =>
            el.hasAttribute("data-low-confidence") &&
            el.textContent?.trim() === word
        );
        if (!run) throw new Error(`run for ${word} not found`);
        return run;
      };

      await user.click(runFor("bravo"));
      expect(screen.getByRole("menu", { name: /resolve/i })).toBeDefined();
      // Hovering a different low-confidence run must not open a tooltip that
      // would overlap the open menu.
      await user.hover(runFor("delta"));
      expect(screen.queryByRole("tooltip")).toBeNull();
    });
  });
});

describe("PassageRow: the row", () => {
  it("shows the timestamp as a button that plays from there", async () => {
    const onSeek = vi.fn();
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, startTime: 829 }}
        onSeek={onSeek}
      />
    );
    const play = screen.getByRole("button", { name: "Play from 13:49" });
    expect(play.textContent).toBe("13:49");
    await userEvent.click(play);
    expect(onSeek).toHaveBeenCalledWith(829);
  });

  it("is plain text, not a button, when the audio cannot be played", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(screen.queryByRole("button", { name: /^Play from/ })).toBeNull();
    expect(screen.getByText("0:00")).toBeDefined();
  });

  it("says the confidence in words, and says when it is low, not by colour alone", () => {
    const { rerender } = render(
      <TranscriptSegment segment={{ ...SEGMENT, confidence: 0.98 }} />
    );
    const text = () =>
      document.querySelector('[title="Average word confidence"]')?.textContent;
    expect(text()).toBe("98% confidence");
    rerender(<TranscriptSegment segment={{ ...SEGMENT, confidence: 0.78 }} />);
    expect(text()).toBe("78% confidence · low");
  });

  it("shows Edited and Accepted as badges that keep their border (AC-X11)", () => {
    const { rerender } = render(
      <TranscriptSegment segment={{ ...SEGMENT, correctedText: "Fixed." }} />
    );
    const edited = screen.getByText("Edited");
    expect(edited.getAttribute("data-slot")).toBe("badge");
    expect(edited.className).toContain("border");
    rerender(<TranscriptSegment segment={{ ...SEGMENT, accepted: true }} />);
    const accepted = screen.getByText("Accepted");
    expect(accepted.getAttribute("data-slot")).toBe("badge");
    expect(accepted.className).toContain("border");
    expect(screen.queryByText("Edited")).toBeNull();
  });

  it("marks the passage being played with aria-current and a bar, not only a colour", () => {
    const { container } = render(
      <TranscriptSegment segment={SEGMENT} isActive />
    );
    const row = container.querySelector('[data-slot="passage-row"]');
    expect(row?.getAttribute("aria-current")).toBe("true");
    expect(row?.className).toContain("border-l-2");
  });

  it("names a low-confidence word and a corrected word for a screen reader", () => {
    const WORDS: SegmentType["words"] = [
      { text: "good", startTime: 0, endTime: 0.5, confidence: 0.97 },
      { text: "morning", startTime: 0.5, endTime: 1.0, confidence: 0.64 },
      { text: "we", startTime: 1.0, endTime: 1.3, confidence: 0.95 },
      { text: "are", startTime: 1.3, endTime: 1.5, confidence: 0.96 },
      { text: "on", startTime: 1.5, endTime: 1.7, confidence: 0.97 },
      { text: "the", startTime: 1.7, endTime: 1.9, confidence: 0.98 },
      { text: "record", startTime: 1.9, endTime: 2.4, confidence: 0.95 },
    ];
    render(
      <TranscriptSegment
        segment={{
          ...SEGMENT,
          words: WORDS,
          wordCorrections: [
            { startWordIndex: 6, endWordIndex: 6, text: "recording." },
          ],
        }}
        onCorrectRange={vi.fn()}
      />
    );
    expect(
      screen.getByRole("button", {
        name: "morning, 64% confidence. Check this word",
      })
    ).toBeDefined();
    expect(
      screen.getByRole("button", { name: "recording, corrected" })
    ).toBeDefined();
  });

  it("names an unsure word without trailing punctuation, with or without a confidence figure", () => {
    expect(unsureWordName("morning.", 0.64)).toBe(
      "morning, 64% confidence. Check this word"
    );
    expect(unsureWordName("morning,", null)).toBe("morning. Check this word");
    expect(unsureWordName("PA/0475", null)).toBe("PA/0475. Check this word");
  });

  it("adds the day to the timestamp and menu names in a hearing of several days", () => {
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, startTime: 829 }}
        onSeek={vi.fn()}
        onCorrect={vi.fn()}
        dayName="Day 2"
        multiDay
      />
    );
    const play = screen.getByRole("button", {
      name: "Play from 13:49, Day 2",
    });
    expect(play.textContent).toBe("13:49");
    expect(
      screen.getByRole("button", { name: "More for passage at 13:49, Day 2" })
    ).toBeDefined();
  });

  it("gives the words no names of their own when they cannot be corrected", () => {
    const WORDS: SegmentType["words"] = [
      { text: "good", startTime: 0, endTime: 0.5, confidence: 0.97 },
      { text: "morning", startTime: 0.5, endTime: 1.0, confidence: 0.64 },
    ];
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, text: "Good morning.", words: WORDS }}
      />
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector("[aria-label]")).toBeNull();
  });
});

describe("PassageRow: the passage menu", () => {
  const FULL = {
    onCorrect: vi.fn(),
    onAccept: vi.fn(),
    onCombinePrevious: vi.fn(),
    onCombineNext: vi.fn(),
    onMarkAnnouncement: vi.fn(),
  };
  const LOW: SegmentType = {
    ...SEGMENT,
    startTime: 829,
    words: [
      { text: "good", startTime: 0, endTime: 0.5, confidence: 0.97 },
      { text: "morning", startTime: 0.5, endTime: 1.0, confidence: 0.6 },
      { text: "we", startTime: 1.0, endTime: 1.3, confidence: 0.95 },
      { text: "are", startTime: 1.3, endTime: 1.5, confidence: 0.96 },
      { text: "on", startTime: 1.5, endTime: 1.7, confidence: 0.97 },
      { text: "the", startTime: 1.7, endTime: 1.9, confidence: 0.98 },
      { text: "record", startTime: 1.9, endTime: 2.4, confidence: 0.95 },
    ],
    correctionHistory: [
      {
        timestamp: "2026-01-15T10:04:00Z",
        kind: "segment",
        previousText: "Good morning.",
        newText: "Good morning. We are on the record.",
      },
    ],
  };

  it("is one button named for its passage, with a popup and an expanded state", async () => {
    render(<TranscriptSegment segment={LOW} {...FULL} />);
    const button = screen.getByRole("button", {
      name: "More for passage at 13:49",
    });
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    await screen.findByRole("menu");
  });

  it("offers Edit section, Accept as correct, Combine above and below and the history", async () => {
    render(<TranscriptSegment segment={LOW} {...FULL} />);
    expect(await menuNames()).toEqual([
      "Edit section",
      "Accept as correct",
      "Combine with section above",
      "Combine with section below",
      "Mark as announcement",
      "View edit history",
    ]);
  });

  it("has no menu at all when nothing can be done to the passage", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(
      screen.queryByRole("button", { name: /^More for passage/ })
    ).toBeNull();
  });

  it("leaves out Combine above on the first passage and Combine below on the last", async () => {
    const { rerender } = render(
      <TranscriptSegment segment={SEGMENT} onCombineNext={vi.fn()} />
    );
    expect(await menuNames()).toEqual(["Combine with section below"]);
    rerender(
      <TranscriptSegment segment={SEGMENT} onCombinePrevious={vi.fn()} />
    );
    expect(await menuNames()).toEqual(["Combine with section above"]);
  });

  it("offers Accept only while there is something to accept", async () => {
    const noHistory = { ...LOW, correctionHistory: undefined };
    const { rerender } = render(
      <TranscriptSegment segment={noHistory} onAccept={vi.fn()} />
    );
    expect(await menuNames()).toEqual(["Accept as correct"]);
    rerender(
      <TranscriptSegment
        segment={{ ...noHistory, accepted: true }}
        onAccept={vi.fn()}
      />
    );
    expect(
      screen.queryByRole("button", { name: /^More for passage/ })
    ).toBeNull();
  });

  it("keeps the items in the order of the live row, with the history last", async () => {
    render(<TranscriptSegment segment={LOW} {...FULL} />);
    const names = await menuNames();
    expect(names[names.length - 1]).toBe("View edit history");
  });

  it("calls the handler the live icon button called", async () => {
    const onAccept = vi.fn().mockResolvedValue(undefined);
    const onCombinePrevious = vi.fn();
    const onCombineNext = vi.fn();
    render(
      <TranscriptSegment
        segment={LOW}
        onAccept={onAccept}
        onCombinePrevious={onCombinePrevious}
        onCombineNext={onCombineNext}
      />
    );
    await choose("Accept as correct");
    expect(onAccept).toHaveBeenCalledTimes(1);
    await choose("Combine with section above");
    expect(onCombinePrevious).toHaveBeenCalledTimes(1);
    expect(onCombineNext).not.toHaveBeenCalled();
    await choose("Combine with section below");
    expect(onCombineNext).toHaveBeenCalledTimes(1);
  });

  it("disables both Combine items while a combine is pending", async () => {
    render(
      <TranscriptSegment
        segment={SEGMENT}
        onCombinePrevious={vi.fn()}
        onCombineNext={vi.fn()}
        combinePending
      />
    );
    await openMenu();
    for (const name of [
      "Combine with section above",
      "Combine with section below",
    ]) {
      expect(
        screen.getByRole("menuitem", { name }).getAttribute("aria-disabled")
      ).toBe("true");
    }
  });

  it("works with the keyboard: Enter opens it, the arrows move, Escape returns to the button", async () => {
    render(<TranscriptSegment segment={LOW} {...FULL} />);
    menuButton().focus();
    await userEvent.keyboard("{Enter}");
    const menu = await screen.findByRole("menu");
    const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
    await waitFor(() => expect(items[0]).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(menuButton()).toHaveFocus();
  });

  it("has Edit section open the editor, and a textbox labelled with the speaker", async () => {
    render(<TranscriptSegment segment={LOW} {...FULL} />);
    await choose("Edit section");
    const box = screen.getByRole("textbox", { name: "Judge · editing" });
    expect(box).toHaveFocus();
    expect(screen.getByText("Ctrl+Enter saves · Esc cancels")).toBeDefined();
  });

  it("shows and hides the change history from the menu", async () => {
    render(<TranscriptSegment segment={LOW} {...FULL} />);
    expect(screen.queryByText("Change history")).toBeNull();
    await choose("View edit history");
    expect(screen.getByText("Change history")).toBeDefined();
    await choose("Hide edit history");
    expect(screen.queryByText("Change history")).toBeNull();
  });
});

describe("PassageRow: editing a passage", () => {
  it("Ctrl+Enter saves", async () => {
    const onCorrect = vi.fn().mockResolvedValue(undefined);
    render(<TranscriptSegment segment={SEGMENT} onCorrect={onCorrect} />);
    await choose("Edit section");
    const box = screen.getByRole("textbox");
    await userEvent.clear(box);
    await userEvent.type(box, "New wording.");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(onCorrect).toHaveBeenCalledWith("New wording.");
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(menuButton()).toHaveFocus();
  });

  it("Ctrl+Enter does not save while a change elsewhere holds edits", async () => {
    const onCorrect = vi.fn();
    const shown = (editsPaused: boolean) => (
      <TranscriptSegment
        segment={SEGMENT}
        onCorrect={onCorrect}
        editsPaused={editsPaused}
      />
    );
    const { rerender } = render(shown(false));
    await choose("Edit section");
    rerender(shown(true));
    await userEvent.type(screen.getByRole("textbox"), " More.");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(onCorrect).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toBeDefined();
  });

  it("a plain Enter adds a line and does not save", async () => {
    const onCorrect = vi.fn();
    render(<TranscriptSegment segment={SEGMENT} onCorrect={onCorrect} />);
    await choose("Edit section");
    await userEvent.type(screen.getByRole("textbox"), "{Enter}");
    expect(onCorrect).not.toHaveBeenCalled();
  });

  it("Escape cancels, saves nothing and returns focus to the passage menu button", async () => {
    const onCorrect = vi.fn();
    render(<TranscriptSegment segment={SEGMENT} onCorrect={onCorrect} />);
    await choose("Edit section");
    await userEvent.type(screen.getByRole("textbox"), " Changed.");
    await userEvent.keyboard("{Escape}");
    expect(onCorrect).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(menuButton()).toHaveFocus();
  });

  it("Cancel and Save also return focus to the menu button", async () => {
    const onCorrect = vi.fn().mockResolvedValue(undefined);
    render(<TranscriptSegment segment={SEGMENT} onCorrect={onCorrect} />);
    await choose("Edit section");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(menuButton()).toHaveFocus();

    await choose("Edit section");
    await userEvent.type(screen.getByRole("textbox"), " Changed.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(menuButton()).toHaveFocus();
  });

  it("keeps Escape from reaching a parent that listens for it", async () => {
    const onKeyDown = vi.fn();
    render(
      <div onKeyDown={onKeyDown}>
        <TranscriptSegment segment={SEGMENT} onCorrect={vi.fn()} />
      </div>
    );
    await choose("Edit section");
    onKeyDown.mockClear();
    await userEvent.keyboard("{Escape}");
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});

describe("PassageRow: the change history", () => {
  const ENTRY = {
    timestamp: "2026-01-15T10:04:00Z",
    kind: "segment" as const,
    previousText: "Good morning.",
    newText: "Good afternoon.",
  };

  it("lists each change with what it was and when, and rolls back to before it", async () => {
    const onRollbackToHistory = vi.fn().mockResolvedValue(undefined);
    render(
      <TranscriptSegment
        segment={{
          ...SEGMENT,
          correctedText: "Good afternoon.",
          correctionHistory: [ENTRY],
        }}
        onRollbackToHistory={onRollbackToHistory}
        onRollback={vi.fn()}
      />
    );
    await choose("View edit history");
    const panel = screen.getByRole("region", { name: "Change history" });
    expect(panel.textContent).toContain("Whole-segment edit");
    expect(panel.textContent).toContain("Good morning.");
    expect(panel.textContent).toContain("Good afternoon.");
    const when = panel.querySelector("time");
    expect(when?.getAttribute("datetime")).toBe("2026-01-15T10:04:00Z");
    expect(when?.textContent).toMatch(/15 Jan 2026/);
    await userEvent.click(
      screen.getByRole("button", { name: "Roll back to before this" })
    );
    expect(onRollbackToHistory).toHaveBeenCalledWith(0);
  });

  it("says who made the changes when the API says, and says nothing of it when it does not", async () => {
    const segment = {
      ...SEGMENT,
      correctedText: "Good afternoon.",
      correctionHistory: [ENTRY],
    };
    const { rerender } = render(
      <TranscriptSegment segment={segment} changedBy="Judge Smith" />
    );
    await choose("View edit history");
    expect(
      screen.getByRole("region", { name: "Change history" }).textContent
    ).toContain("Judge Smith");
    rerender(<TranscriptSegment segment={segment} />);
    expect(
      screen.getByRole("region", { name: "Change history" }).textContent
    ).not.toMatch(/ by | · undefined/);
  });

  it("rolls the whole section back with Roll back whole section", async () => {
    const onRollback = vi.fn().mockResolvedValue(undefined);
    render(
      <TranscriptSegment
        segment={{
          ...SEGMENT,
          correctedText: "Good afternoon.",
          correctionHistory: [ENTRY],
        }}
        onRollback={onRollback}
      />
    );
    await choose("View edit history");
    await userEvent.click(
      screen.getByRole("button", { name: "Roll back whole section" })
    );
    expect(onRollback).toHaveBeenCalledTimes(1);
  });
});

describe("PassageRow: renaming the speaker", () => {
  const openRename = async (
    props: {
      speakerPassageCount?: number;
      multiDay?: boolean;
      onRenameSpeaker?: (
        speaker: string,
        applyToAll: boolean
      ) => Promise<void> | void;
    } = {}
  ) => {
    const onRenameSpeaker =
      props.onRenameSpeaker ?? vi.fn().mockResolvedValue(undefined);
    render(
      <TranscriptSegment
        segment={SEGMENT}
        onRenameSpeaker={onRenameSpeaker}
        speakerPassageCount={props.speakerPassageCount}
        multiDay={props.multiDay}
      />
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Rename speaker",
    });
    const input = within(dialog).getByLabelText("Name") as HTMLInputElement;
    return { onRenameSpeaker, input, dialog };
  };
  const rename = () => screen.getByRole("button", { name: "Rename" });

  it("offers no rename control without an onRenameSpeaker handler", () => {
    render(<TranscriptSegment segment={SEGMENT} />);
    expect(
      screen.queryByRole("button", { name: /rename speaker/i })
    ).toBeNull();
  });

  it("opens a dialog with the current name in a field called Name, and the two scopes", async () => {
    const { input, dialog } = await openRename({ speakerPassageCount: 4 });
    expect(input.value).toBe("Judge");
    expect(input).toHaveFocus();
    expect(
      within(dialog).getByRole("radio", { name: "Just this passage" })
    ).toBeDefined();
    expect(
      within(dialog).getByRole("radio", {
        name: "Every passage by this speaker in this recording (4)",
      })
    ).toBeDefined();
  });

  it("says 'on this day' when the hearing has several days, never 'on every day' (DIAAT-428)", async () => {
    const { dialog } = await openRename({
      speakerPassageCount: 3,
      multiDay: true,
    });
    expect(
      within(dialog).getByRole("radio", {
        name: "Every passage by this speaker on this day (3)",
      })
    ).toBeDefined();
    expect(dialog.textContent).not.toMatch(/every day|each day|all days/i);
    expect(dialog.textContent).not.toMatch(/hearing-wide|whole hearing/i);
  });

  it("renames just this passage by default, so Enter in the field cannot change the whole day", async () => {
    const { onRenameSpeaker, input, dialog } = await openRename({
      speakerPassageCount: 3,
    });
    expect(
      within(dialog)
        .getByRole("radio", { name: "Just this passage" })
        .getAttribute("aria-checked")
    ).toBe("true");
    await userEvent.clear(input);
    await userEvent.type(input, "  Judge Smith ");
    await userEvent.click(rename());
    expect(onRenameSpeaker).toHaveBeenCalledWith("Judge Smith", false);
  });

  it("renames every passage of the day when that is chosen", async () => {
    const { onRenameSpeaker, input, dialog } = await openRename({
      speakerPassageCount: 3,
    });
    await userEvent.click(
      within(dialog).getByRole("radio", {
        name: "Every passage by this speaker in this recording (3)",
      })
    );
    await userEvent.clear(input);
    await userEvent.type(input, "Judge Smith");
    await userEvent.click(rename());
    expect(onRenameSpeaker).toHaveBeenCalledWith("Judge Smith", true);
  });

  it("names the scope group once", async () => {
    const { dialog } = await openRename({ speakerPassageCount: 3 });
    expect(within(dialog).getAllByRole("radiogroup")).toHaveLength(1);
    expect(within(dialog).getAllByText("Change")).toHaveLength(1);
    expect(
      dialog.querySelector('[role="radiogroup"][aria-label="Change"]')
    ).toBeNull();
  });

  it("renames just this passage when that is chosen", async () => {
    const { onRenameSpeaker, input, dialog } = await openRename({
      speakerPassageCount: 3,
    });
    await userEvent.click(
      within(dialog).getByRole("radio", { name: "Just this passage" })
    );
    await userEvent.clear(input);
    await userEvent.type(input, "Judge Smith");
    await userEvent.click(rename());
    expect(onRenameSpeaker).toHaveBeenCalledWith("Judge Smith", false);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Enter in the field saves", async () => {
    const { onRenameSpeaker, input } = await openRename();
    await userEvent.clear(input);
    await userEvent.type(input, "Judge Smith{Enter}");
    expect(onRenameSpeaker).toHaveBeenCalledWith("Judge Smith", false);
  });

  it("shows an error and does not save an empty name", async () => {
    const { onRenameSpeaker, input } = await openRename();
    await userEvent.clear(input);
    await userEvent.click(rename());
    expect(onRenameSpeaker).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Enter a speaker name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(
      screen.getByRole("alert").id
    );
  });

  it("closes without saving when the name is unchanged", async () => {
    const { onRenameSpeaker } = await openRename();
    await userEvent.click(rename());
    expect(onRenameSpeaker).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Cancel and Escape discard the edit and return focus to the rename button", async () => {
    const { onRenameSpeaker, input } = await openRename();
    await userEvent.type(input, " Smith");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    ).toHaveFocus();

    await userEvent.click(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    await userEvent.type(
      await screen.findByLabelText("Name"),
      " Smith{Escape}"
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onRenameSpeaker).not.toHaveBeenCalled();
    expect(screen.getByText("Judge")).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    ).toHaveFocus();
  });

  it("closes an open dialog when the speaker is renamed elsewhere", async () => {
    const onRenameSpeaker = vi.fn();
    const { rerender } = render(
      <TranscriptSegment segment={SEGMENT} onRenameSpeaker={onRenameSpeaker} />
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    await screen.findByRole("dialog");
    rerender(
      <TranscriptSegment
        segment={{ ...SEGMENT, speaker: "Judge Smith" }}
        onRenameSpeaker={onRenameSpeaker}
      />
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      screen.getByRole("button", { name: "Rename speaker Judge Smith" })
    ).toBeDefined();
  });

  it("keeps the dialog open with an error when saving fails", async () => {
    const onRenameSpeaker = vi.fn().mockRejectedValue(new Error("boom"));
    const { input } = await openRename({ onRenameSpeaker });
    await userEvent.type(input, " Smith");
    await userEvent.click(rename());
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /could not be saved/
    );
    expect(screen.getByRole("dialog")).toBeDefined();
  });

  it("can be typed in but not saved while a change elsewhere holds edits", async () => {
    const onRenameSpeaker = vi.fn();
    const shown = (editsPaused: boolean) => (
      <TranscriptSegment
        segment={SEGMENT}
        onRenameSpeaker={onRenameSpeaker}
        editsPaused={editsPaused}
      />
    );
    const { rerender } = render(shown(false));
    await userEvent.click(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    rerender(shown(true));
    const input = (await screen.findByLabelText("Name")) as HTMLInputElement;
    await userEvent.type(input, " Smith");
    expect(input.value).toBe("Judge Smith");
    expect((rename() as HTMLButtonElement).disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(onRenameSpeaker).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
  });
});

describe("PassageRow: tooltips", () => {
  it("shows a rename tooltip while keeping the speaker in the accessible name", async () => {
    const user = userEvent.setup();
    render(<TranscriptSegment segment={SEGMENT} onRenameSpeaker={vi.fn()} />);
    await user.hover(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Rename speaker"
    );
  });
});

// DIAAT-458: marking a section replaces it, and a draft open in it would go
// with it.
describe("TranscriptSegment mark as announcement", () => {
  const text = () =>
    screen.queryByRole("button", {
      name: "Mark as announcement",
      hidden: true,
    });

  it("offers no mark in the menu while the speaker is being renamed, and the words on a section marked as speech go too", async () => {
    render(
      <TranscriptSegment
        segment={SEGMENT}
        onRenameSpeaker={vi.fn()}
        onMarkAnnouncement={vi.fn()}
      />
    );
    expect(await menuNames()).toEqual(["Mark as announcement"]);
    await userEvent.click(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    await screen.findByRole("dialog");
    expect(menuButton).toThrow();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await menuNames()).toEqual(["Mark as announcement"]);
  });

  it("shows the words on a section marked as speech, and takes them away while the speaker is being renamed", async () => {
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, kind: "speech" }}
        onRenameSpeaker={vi.fn()}
        onMarkAnnouncement={vi.fn()}
      />
    );
    expect(text()).not.toBeNull();
    // Marked as speech, the section is offered the words, not a menu item.
    expect(
      screen.queryByRole("button", { name: /^More for passage/ })
    ).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    await screen.findByRole("dialog");
    expect(text()).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(text()).not.toBeNull());
  });

  it("opens neither the text nor the speaker for editing while the section is being marked", async () => {
    let finish: () => void = () => undefined;
    const onMarkAnnouncement = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    render(
      <TranscriptSegment
        segment={SEGMENT}
        onCorrect={vi.fn()}
        onRenameSpeaker={vi.fn()}
        onMarkAnnouncement={onMarkAnnouncement}
      />
    );
    const rename = screen.getByRole("button", {
      name: "Rename speaker Judge",
    }) as HTMLButtonElement;

    await choose("Mark as announcement");

    expect(rename.disabled).toBe(true);
    await openMenu();
    const edit = screen.getByRole("menuitem", { name: "Edit section" });
    expect(edit.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(edit);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await userEvent.click(rename);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    finish();

    await waitFor(() => expect(rename.disabled).toBe(false));
    await openMenu();
    expect(
      screen
        .getByRole("menuitem", { name: "Edit section" })
        .getAttribute("aria-disabled")
    ).toBeNull();
  });

  // "morning" is below the threshold, so it can be corrected on its own.
  const WORDS: SegmentType["words"] = [
    { text: "good", startTime: 0, endTime: 0.5, confidence: 0.97 },
    { text: "morning", startTime: 0.5, endTime: 1.0, confidence: 0.6 },
    { text: "we", startTime: 1.0, endTime: 1.3, confidence: 0.95 },
    { text: "are", startTime: 1.3, endTime: 1.5, confidence: 0.96 },
    { text: "on", startTime: 1.5, endTime: 1.7, confidence: 0.97 },
    { text: "the", startTime: 1.7, endTime: 1.9, confidence: 0.98 },
    { text: "record", startTime: 1.9, endTime: 2.4, confidence: 0.95 },
  ];
  const word = () => screen.getByRole("button", { name: /morning/ });

  it("offers no mark while a word of the section is being corrected", async () => {
    render(
      <TranscriptSegment
        segment={{ ...SEGMENT, words: WORDS }}
        onCorrectRange={vi.fn()}
        onMarkAnnouncement={vi.fn()}
      />
    );
    expect(await menuNames()).toEqual(["Mark as announcement"]);

    await userEvent.click(word());
    expect(screen.getByRole("textbox")).toBeDefined();
    expect(await menuHas("Mark as announcement")).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await menuNames()).toEqual(["Mark as announcement"]);
  });

  it("saves nothing and opens no editor while a mark or a combine is saved on the page", async () => {
    render(
      <TranscriptSegment
        segment={{
          ...SEGMENT,
          words: WORDS,
          wordCorrections: [
            { startWordIndex: 6, endWordIndex: 6, text: "recording." },
          ],
          correctionHistory: [
            {
              timestamp: "2026-01-01T00:00:00Z",
              kind: "segment",
              previousText: "Good morning.",
              newText: SEGMENT.text,
            },
          ],
        }}
        onCorrect={vi.fn()}
        onCorrectRange={vi.fn()}
        onAccept={vi.fn()}
        onRenameSpeaker={vi.fn()}
        onRollback={vi.fn()}
        onRollbackToHistory={vi.fn()}
        onMarkAnnouncement={vi.fn()}
        editsPaused
      />
    );
    const button = (name: string | RegExp) =>
      screen.getByRole("button", { name }) as HTMLButtonElement;
    const corrected = button(/recording/);

    expect(button("Rename speaker Judge").disabled).toBe(true);
    await openMenu();
    expect(
      ["Accept as correct", "Edit section", "Mark as announcement"].map(
        (name) =>
          screen.getByRole("menuitem", { name }).getAttribute("aria-disabled")
      )
    ).toEqual(["true", "true", null]);
    await userEvent.keyboard("{Escape}");
    expect(
      [word(), corrected].map((words) => words.getAttribute("aria-disabled"))
    ).toEqual(["true", "true"]);
    await userEvent.click(word());
    await userEvent.click(corrected);
    expect(screen.queryByRole("textbox")).toBeNull();
    await choose("View edit history");
    expect(
      [/roll back whole section/i, /roll back to before this/i].map(
        (name) => button(name).disabled
      )
    ).toEqual([true, true]);
  });

  it("opens no resolve menu while edits are paused, and holds the choices of one already open", async () => {
    const segment: SegmentType = {
      ...SEGMENT,
      words: WORDS,
      alternatives: [
        {
          startWordIndex: 0,
          endWordIndex: 6,
          candidates: [
            { text: SEGMENT.text },
            { text: "Good mourning. We are on the record.", confidence: 0.48 },
          ],
        },
      ],
    };
    const shown = (editsPaused: boolean) => (
      <TranscriptSegment
        segment={segment}
        onCorrectRange={vi.fn()}
        editsPaused={editsPaused}
      />
    );
    const { rerender } = render(shown(true));

    await userEvent.click(word());
    expect(screen.queryByRole("menu")).toBeNull();

    rerender(shown(false));
    await userEvent.click(word());
    rerender(shown(true));
    expect(
      screen
        .getAllByRole("menuitem")
        .map((item) => (item as HTMLButtonElement).disabled)
    ).toEqual([true, true]);
  });

  it.each([
    ["a word heard with low confidence", /morning/, 1],
    ["a phrase corrected before", /recording/, 6],
  ])("keeps what is typed in the editor of %s while edits are paused, and saves it after", async (_, name, index) => {
    const onCorrectRange = vi.fn().mockResolvedValue(undefined);
    const segment = {
      ...SEGMENT,
      words: WORDS,
      wordCorrections: [
        { startWordIndex: 6, endWordIndex: 6, text: "recording." },
      ],
    };
    const shown = (editsPaused: boolean) => (
      <TranscriptSegment
        segment={segment}
        onCorrectRange={onCorrectRange}
        editsPaused={editsPaused}
      />
    );
    const button = (name: string) =>
      screen.getByRole("button", { name }) as HTMLButtonElement;
    const { rerender } = render(shown(false));
    await userEvent.click(screen.getByRole("button", { name }));

    rerender(shown(true));
    const input = screen.getByRole("textbox", { name: "" });
    await userEvent.clear(input);
    await userEvent.type(input, "afternoon.{Enter}");

    expect(onCorrectRange).not.toHaveBeenCalled();
    expect(button("Accept").disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);

    rerender(shown(false));
    await userEvent.click(button("Accept"));
    expect(onCorrectRange).toHaveBeenCalledWith(index, index, "afternoon.");
  });

  it.each([
    ["gives focus back to Rename speaker", false],
    ["leaves focus where it was moved", true],
  ])("%s when edits resume, if the rename was cancelled while they were paused", async (_, movedOn) => {
    const shown = (editsPaused: boolean) => (
      <>
        <button type="button">Elsewhere</button>
        <TranscriptSegment
          segment={SEGMENT}
          onRenameSpeaker={vi.fn()}
          editsPaused={editsPaused}
        />
      </>
    );
    const button = (name: string) => screen.getByRole("button", { name });
    const { rerender } = render(shown(false));
    await userEvent.click(button("Rename speaker Judge"));

    rerender(shown(true));
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(document.body);
    if (movedOn) button("Elsewhere").focus();

    rerender(shown(false));
    expect(document.activeElement).toBe(
      button(movedOn ? "Elsewhere" : "Rename speaker Judge")
    );
  });

  it("keeps a section's whole text being edited while edits are paused, and saves it after", async () => {
    const onCorrect = vi.fn().mockResolvedValue(undefined);
    const shown = (editsPaused: boolean) => (
      <TranscriptSegment
        segment={SEGMENT}
        onCorrect={onCorrect}
        editsPaused={editsPaused}
      />
    );
    const save = () =>
      screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    const { rerender } = render(shown(false));
    await choose("Edit section");

    rerender(shown(true));
    await userEvent.type(screen.getByRole("textbox"), " Be seated.");

    expect(save().disabled).toBe(true);
    expect(onCorrect).not.toHaveBeenCalled();

    rerender(shown(false));
    await userEvent.click(save());
    expect(onCorrect).toHaveBeenCalledWith(`${SEGMENT.text} Be seated.`);
  });
});

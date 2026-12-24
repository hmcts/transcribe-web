import { describe, expect, it } from "vitest";
import {
  findQuote,
  isQuoted,
  passageKey,
  QUOTE_CHECK_WORDS,
  quotedMessage,
  quoteTarget,
  quoteTimeLabel,
  unquotedMessage,
} from "@/lib/decision/quotes";
import type { Block, Quote } from "@/lib/decision/types";
import { completeDocument } from "../../fixtures/decision-document";

// DIAAT-545, DA-15: the pure part of the Quote entry points.

function dictated(tag: string, label: string, index: number): Block {
  return {
    tag,
    label,
    kind: "dictated",
    source: { kind: "notes", text: label, section_index: index },
    state: "filled",
    paragraphs: [{ text: "x" }],
    editable: true,
    edited: false,
    source_changed: false,
  };
}

function quote(over: Partial<Quote> = {}): Quote {
  return {
    id: "q-1",
    recording_id: "job-1",
    day: "2026-12-14",
    segment_id: "seg-1",
    start_time: 12,
    speaker: "Ms Okafor",
    text: "Words.",
    section_tag: "Evidence",
    unconfirmed_words: false,
    segment_present: true,
    ...over,
  };
}

describe("quoteTarget", () => {
  it("is the box tagged or labelled Evidence in the fixture template", () => {
    expect(quoteTarget(completeDocument())).toEqual({
      tag: "Evidence",
      label: "Evidence",
    });
  });

  it("prefers a box labelled Evidence (any case) over an earlier box", () => {
    const blocks = {
      A: dictated("A", "Introduction", 0),
      B: dictated("B", "  EVIDENCE ", 1),
    };
    expect(quoteTarget({ blocks })).toEqual({ tag: "B", label: "  EVIDENCE " });
  });

  it("accepts 'The evidence' as the label", () => {
    const blocks = {
      A: dictated("A", "Introduction", 0),
      B: dictated("B", "The evidence", 1),
    };
    expect(quoteTarget({ blocks })?.tag).toBe("B");
  });

  it("falls back to the first dictated box by its place among them, not by key order", () => {
    const blocks = {
      Z: dictated("Z", "Reasons", 1),
      A: dictated("A", "Introduction", 0),
    };
    expect(quoteTarget({ blocks })?.tag).toBe("A");
  });

  it("is null when the template has no dictated box", () => {
    const doc = completeDocument();
    const blocks = Object.fromEntries(
      Object.entries(doc.blocks).filter(([, b]) => b.kind !== "dictated")
    );
    expect(quoteTarget({ blocks })).toBeNull();
  });
});

describe("finding a passage's quote", () => {
  const quotes = [quote(), quote({ id: "q-2", recording_id: "job-2" })];

  it("matches the job and the segment together (a segment id is only unique in its job)", () => {
    expect(findQuote(quotes, "job-1", "seg-1")?.id).toBe("q-1");
    expect(findQuote(quotes, "job-2", "seg-1")?.id).toBe("q-2");
    expect(isQuoted(quotes, "job-3", "seg-1")).toBe(false);
    expect(isQuoted(quotes, "job-1", "seg-9")).toBe(false);
  });

  it("keys a passage by job and segment", () => {
    expect(passageKey("j", "s")).toBe("j:s");
  });
});

describe("the words", () => {
  it("says the time alone, or with the day in lower case", () => {
    expect(quoteTimeLabel(829)).toBe("13:49");
    expect(quoteTimeLabel(829, "Day 2")).toBe("day 2, 13:49");
    expect(quoteTimeLabel(829, "Day 2, recording 1")).toBe(
      "day 2, recording 1, 13:49"
    );
  });

  it("names the section and the time, and adds the check only for unconfirmed words", () => {
    expect(quotedMessage("Evidence", "13:49", false)).toBe(
      "Quoted in the decision under “Evidence”, with a link to 13:49."
    );
    expect(quotedMessage("Evidence", "13:49", true)).toBe(
      `Quoted in the decision under “Evidence”, with a link to 13:49. ${QUOTE_CHECK_WORDS}`
    );
    expect(unquotedMessage("13:49")).toBe(
      "Quote at 13:49 taken out of the decision."
    );
  });
});

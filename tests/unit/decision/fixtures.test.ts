import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  completeDocument,
  DRAFT_NOTICE,
  FIXTURE_HEARING_IDS,
  FIXTURE_TEMPLATE_ID,
  incompleteDocument,
  issuedDocument,
  twoDayDocument,
} from "../../fixtures/decision-document";
import { contractProblems } from "./contract";

// The documents the Decision tests and the local API stand-in share, held to the contract
// (specs/decision-ask.md 2.2), and the JSON the stand-in reads kept equal to them.
//
// After changing a fixture, regenerate the JSON with:
//   UPDATE_DECISION_FIXTURE=1 yarn vitest run tests/unit/decision/fixtures.test.ts

const JSON_FILE = join(
  __dirname,
  "..",
  "..",
  "fixtures",
  "decision-documents.json"
);

const ALL = {
  complete: completeDocument,
  incomplete: incompleteDocument,
  issued: issuedDocument,
  two_day: twoDayDocument,
};

describe("decision fixtures", () => {
  it.each(Object.entries(ALL))("%s holds to the contract", (_name, make) => {
    expect(contractProblems(make())).toEqual([]);
  });

  it("gives a fresh copy every time", () => {
    const first = completeDocument();
    first.blocks.Appellant.paragraphs[0].text = "changed";
    first.gaps.push({ tag: "x", label: "x", kind: "question" });
    expect(completeDocument().blocks.Appellant.paragraphs[0].text).not.toBe(
      "changed"
    );
    expect(completeDocument().gaps).toEqual([]);
  });

  it("the complete one has no gaps, no notice and one box of every kind", () => {
    const doc = completeDocument();
    expect(doc.gaps).toEqual([]);
    expect(doc.incomplete).toBe(false);
    expect(doc.notice).toBeNull();
    expect(doc.state).toBe("none");
    expect(new Set(Object.values(doc.blocks).map((b) => b.kind))).toEqual(
      new Set(["question", "dictated", "from_list", "same_as"])
    );
    expect(new Set(Object.values(doc.blocks).map((b) => b.state))).toContain(
      "empty_optional"
    );
    // A table, a heading, a list item and a part the page cannot show.
    const kinds = new Set(doc.layout.map((n) => n.kind));
    expect(kinds).toEqual(
      new Set(["heading", "paragraph", "table", "unsupported"])
    );
  });

  it("the incomplete one has a gap of each kind, markers, and the notice first", () => {
    const doc = incompleteDocument();
    expect(doc.gaps.map((g) => g.kind)).toEqual([
      "question",
      "invalid",
      "dictated",
    ]);
    expect(doc.gaps[1].message).toBeTruthy();
    expect(doc.incomplete).toBe(true);
    expect(doc.notice).toBe(DRAFT_NOTICE);
    expect(doc.layout[0]).toMatchObject({ kind: "notice" });
    expect(doc.blocks.Appellant.paragraphs[0].text).toBe("[Appellant name]");
    expect(doc.blocks.Reasons.paragraphs[0].text).toBe(
      "[Reasons: nothing dictated yet]"
    );
    expect(doc.progress).toEqual({ done: 3, total: 5 });
  });

  it("the issued one is locked", () => {
    const doc = issuedDocument();
    expect(doc.state).toBe("issued");
    expect(doc.issued_at).toBeTruthy();
    expect(Object.values(doc.blocks).some((b) => b.editable)).toBe(false);
  });

  it("the two-day one has quotes from both days, one to check and one whose segment is gone", () => {
    const doc = twoDayDocument();
    expect(doc.quotes.map((q) => q.day)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-15",
    ]);
    expect(doc.quotes.some((q) => q.unconfirmed_words)).toBe(true);
    expect(doc.quotes.some((q) => !q.segment_present)).toBe(true);
    // Each quote prints under its box as `<speaker> said: “<text>”`.
    const printed = doc.blocks.Evidence.paragraphs.map((p) => p.text);
    for (const q of doc.quotes)
      expect(printed).toContain(`${q.speaker} said: “${q.text}”`);
  });

  it("the contract check catches what it should", () => {
    const doc = incompleteDocument();
    doc.gaps = [];
    expect(contractProblems(doc).join("|")).toMatch(/not listed/);
    const issued = issuedDocument();
    issued.blocks.Reasons.editable = true;
    expect(contractProblems(issued).join("|")).toMatch(/locked/);
    const orphan = completeDocument();
    delete (orphan.blocks as Record<string, unknown>).Appellant;
    expect(contractProblems(orphan).join("|")).toMatch(/no block/);
  });

  it("the JSON the local API stand-in reads is the same documents", () => {
    const actual = `${JSON.stringify(
      {
        template_id: FIXTURE_TEMPLATE_ID,
        hearing_ids: FIXTURE_HEARING_IDS,
        complete: completeDocument(),
        incomplete: incompleteDocument(),
        issued: issuedDocument(),
        two_day: twoDayDocument(),
      },
      null,
      2
    )}\n`;
    if (process.env.UPDATE_DECISION_FIXTURE) writeFileSync(JSON_FILE, actual);
    expect(actual).toBe(readFileSync(JSON_FILE, "utf8"));
  });
});

import { describe, expect, it } from "vitest";
import type { AvailableTemplate, TemplateFormField } from "@/lib/templates-api";
import {
  dictationSummary,
  planTemplateChange,
} from "@/lib/workspace/template-change";

// DIAAT-547, workspace-17 (S-4.3, SD-15): what changing template does to the answers and the
// dictation. Nothing is deleted; answers carry by box tag; what a template does not ask is kept
// and given back.

function field(
  tag: string,
  label: string,
  extra: Partial<TemplateFormField> = {}
): TemplateFormField {
  return { tag, label, type: "text", required: true, options: [], ...extra };
}

function template(
  name: string,
  fields: TemplateFormField[],
  sections?: { tag: string; label: string }[]
): AvailableTemplate {
  return {
    id: name,
    name,
    service: null,
    fields,
    ...(sections && { sections }),
  };
}

const JUDGMENT = template(
  "Judgment",
  [
    field("Reference", "Case number"),
    field("Appellant", "Appellant"),
    field("Hearing", "Date of hearing", { type: "date" }),
  ],
  [
    { tag: "Background", label: "Background" },
    { tag: "Facts", label: "Facts" },
  ]
);
const REASONS = template(
  "Short reasons",
  [
    field("Reference", "Case number"),
    field("Decision", "Decision", {
      type: "dropdown",
      options: [{ value: "a", label: "Allowed" }],
    }),
    field("Note", "Note", { required: false }),
  ],
  [{ tag: "Facts", label: "Facts" }]
);

describe("planTemplateChange: answers", () => {
  it("carries an answer by box tag, drops the rest to 'not used', and lists new questions", () => {
    const plan = planTemplateChange(
      JUDGMENT,
      REASONS,
      { Reference: "1/2026", Appellant: "A Person" },
      {}
    );
    expect(plan.carried).toEqual([{ tag: "Reference", label: "Case number" }]);
    expect(plan.notUsed).toEqual([{ tag: "Appellant", label: "Appellant" }]);
    expect(plan.newQuestions).toEqual([
      { tag: "Decision", label: "Decision", required: true },
      { tag: "Note", label: "Note", required: false },
    ]);
    expect(plan.nextValues).toEqual({ Reference: "1/2026" });
    // Nothing is deleted: the answer the new template does not ask is kept.
    expect(plan.nextKept).toEqual({ Appellant: "A Person" });
  });

  it("does not list an unanswered question as carried or not used", () => {
    const plan = planTemplateChange(JUDGMENT, REASONS, { Reference: "  " }, {});
    expect(plan.carried).toEqual([]);
    expect(plan.notUsed).toEqual([]);
    expect(plan.nextKept).toEqual({});
    expect(plan.newQuestions.map((q) => q.tag)).toEqual([
      "Reference",
      "Decision",
      "Note",
    ]);
  });

  it("gives kept answers back when the template asks them again, both ways, repeatedly", () => {
    const start = { Reference: "1/2026", Appellant: "A Person" };
    const there = planTemplateChange(JUDGMENT, REASONS, start, {});
    const back = planTemplateChange(
      REASONS,
      JUDGMENT,
      there.nextValues,
      there.nextKept
    );
    expect(back.nextValues).toEqual(start);
    expect(back.nextKept).toEqual({});
    expect(back.carried.map((q) => q.tag)).toEqual(["Reference", "Appellant"]);
    expect(back.notUsed).toEqual([]);

    // And again: nothing is lost on the second round.
    const again = planTemplateChange(
      JUDGMENT,
      REASONS,
      back.nextValues,
      back.nextKept
    );
    expect(again.nextValues).toEqual(there.nextValues);
    expect(again.nextKept).toEqual(there.nextKept);
  });

  it("keeps answers across a third template and gives them back with the page's own winning", () => {
    const third = template("Third", [field("Other", "Other")]);
    const one = planTemplateChange(
      JUDGMENT,
      REASONS,
      { Reference: "1/2026", Appellant: "A Person" },
      {}
    );
    const two = planTemplateChange(
      REASONS,
      third,
      { ...one.nextValues, Decision: "a" },
      one.nextKept
    );
    expect(two.nextValues).toEqual({});
    expect(two.nextKept).toEqual({
      Appellant: "A Person",
      Reference: "1/2026",
      Decision: "a",
    });
    // Answers kept from before are not listed again as "not used"; the page's own are.
    expect(two.notUsed.map((q) => q.tag).sort()).toEqual([
      "Decision",
      "Reference",
    ]);
    const three = planTemplateChange(third, JUDGMENT, {}, two.nextKept);
    expect(three.nextValues).toEqual({
      Reference: "1/2026",
      Appellant: "A Person",
    });
    expect(three.nextKept).toEqual({ Decision: "a" });
  });

  it("lets the page's answer win over a kept one for the same tag", () => {
    const plan = planTemplateChange(
      JUDGMENT,
      REASONS,
      { Reference: "new" },
      { Reference: "old" }
    );
    expect(plan.nextValues).toEqual({ Reference: "new" });
  });

  it("keeps an answer that does not fit the new question's choices, under its tag", () => {
    const from = template("From", [field("Decision", "Decision")]);
    const plan = planTemplateChange(
      from,
      REASONS,
      { Decision: "Dismissed" },
      {}
    );
    expect(plan.carried).toEqual([]);
    expect(plan.notUsed).toEqual([{ tag: "Decision", label: "Decision" }]);
    expect(plan.nextValues).toEqual({});
    expect(plan.nextKept).toEqual({ Decision: "Dismissed" });
    // A multiple choice that would lose a choice does not carry either.
    const multi = (options: string[]) =>
      template("M", [
        field("Issues", "Issues", {
          type: "multi_select",
          options: options.map((value) => ({ value, label: value })),
        }),
      ]);
    const narrowed = planTemplateChange(
      multi(["a", "b"]),
      multi(["a"]),
      { Issues: ["a", "b"] },
      {}
    );
    expect(narrowed.nextValues).toEqual({});
    expect(narrowed.nextKept).toEqual({ Issues: ["a", "b"] });
    const whole = planTemplateChange(
      multi(["a", "b"]),
      multi(["a", "b", "c"]),
      { Issues: ["a", "b"] },
      {}
    );
    expect(whole.nextValues).toEqual({ Issues: ["a", "b"] });
  });

  it("keeps a yes/no answer of either value, and a typed answer, as given", () => {
    const yn = template("YN", [
      field("Rep", "Represented", { type: "yes_no" }),
    ]);
    const plan = planTemplateChange(yn, yn, { Rep: false }, {});
    expect(plan.nextValues).toEqual({ Rep: false });
    expect(plan.carried).toHaveLength(1);
  });

  it("keeps a name the judge cleared on purpose cleared in the new template", () => {
    const named = template("Named", [
      field("Judge", "Judge", { prefill: "judge_name" }),
    ]);
    const plan = planTemplateChange(named, named, { Judge: "" }, {});
    expect(plan.nextValues).toEqual({ Judge: "" });
    expect(plan.carried).toEqual([]);
  });

  it("names answers saved for a template no longer offered by their tags", () => {
    const plan = planTemplateChange(
      null,
      REASONS,
      { Reference: "1/2026", Gone: "x" },
      {}
    );
    expect(plan.carried).toEqual([{ tag: "Reference", label: "Case number" }]);
    expect(plan.notUsed).toEqual([{ tag: "Gone", label: "Gone" }]);
    expect(plan.nextKept).toEqual({ Gone: "x" });
  });

  it("is safe for a tag called __proto__ or constructor", () => {
    const risky = template("Risky", [
      field("__proto__", "Proto"),
      field("constructor", "Constructor"),
    ]);
    const values = Object.fromEntries([
      ["__proto__", "p"],
      ["constructor", "c"],
      ["Reference", "1/2026"],
    ]);
    const there = planTemplateChange(null, risky, {}, values);
    expect(Object.hasOwn(there.nextValues, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(there.nextValues)).toBe(Object.prototype);
    expect(Object.keys(there.nextValues).sort()).toEqual([
      "__proto__",
      "constructor",
    ]);
    expect(there.carried.map((q) => q.tag)).toEqual([
      "__proto__",
      "constructor",
    ]);
    expect(Object.keys(there.nextKept)).toEqual(["Reference"]);
    // And a template that asks neither keeps both as own entries.
    const away = planTemplateChange(
      risky,
      REASONS,
      there.nextValues,
      there.nextKept
    );
    expect(Object.keys(away.nextKept).sort()).toEqual([
      "__proto__",
      "constructor",
    ]);
    expect(away.nextValues).toEqual({ Reference: "1/2026" });
    expect(Object.hasOwn(away.nextKept, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("does not change what it is given", () => {
    const values = { Reference: "1/2026", Appellant: "A" };
    const kept = { Old: "x" };
    planTemplateChange(JUDGMENT, REASONS, values, kept);
    expect(values).toEqual({ Reference: "1/2026", Appellant: "A" });
    expect(kept).toEqual({ Old: "x" });
  });
});

describe("planTemplateChange: dictation", () => {
  it("says which sections carry over and which stay in the notes but are not printed", () => {
    const plan = planTemplateChange(
      JUDGMENT,
      REASONS,
      {},
      {},
      {
        "box:Background": 40,
        "box:Facts": 12,
      }
    );
    expect(plan.dictation).toEqual({
      carried: ["Facts"],
      notPrinted: ["Background"],
    });
    expect(dictationSummary(plan)).toBe(
      "Facts carries over. Background stays in your notes but won’t be printed."
    );
  });

  it("uses the section's name, and the tag for one already not printed", () => {
    const plan = planTemplateChange(
      REASONS,
      JUDGMENT,
      {},
      {},
      {
        "box:Facts": 5,
        "box:Evidence": 9,
        "box:Background": 3,
      }
    );
    expect(plan.dictation.carried).toEqual(["Background", "Facts"]);
    expect(plan.dictation.notPrinted).toEqual(["Evidence"]);
    expect(dictationSummary(plan)).toContain("Background, Facts carry over.");
  });

  it("says nothing is lost when no section is left out, and when nothing was dictated", () => {
    const some = planTemplateChange(
      REASONS,
      REASONS,
      {},
      {},
      { "box:Facts": 2 }
    );
    expect(dictationSummary(some)).toBe("Facts carries over. Nothing is lost.");
    const none = planTemplateChange(
      REASONS,
      JUDGMENT,
      {},
      {},
      { "box:Facts": 0 }
    );
    expect(none.dictation).toEqual({ carried: [], notPrinted: [] });
    expect(dictationSummary(none)).toBe("Nothing is lost.");
  });

  it("carries dictation that has no section of its own into the new template", () => {
    const plan = planTemplateChange(
      template("One", []),
      JUDGMENT,
      {},
      {},
      { background: 30 }
    );
    expect(plan.dictation).toEqual({ carried: ["Dictation"], notPrinted: [] });
  });

  it("leaves every box not printed when the new template has no sections", () => {
    const plan = planTemplateChange(
      JUDGMENT,
      template("Bare", []),
      {},
      {},
      {
        "box:Facts": 4,
      }
    );
    expect(plan.dictation.notPrinted).toEqual(["Facts"]);
  });
});

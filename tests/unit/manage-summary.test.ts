import { describe, expect, it } from "vitest";
import type { ContentList } from "@/lib/admin-api";
import { flagLabel } from "@/lib/manage/flag-names";
import {
  count,
  emptyItems,
  flagsTile,
  joinAnd,
  jurisdictionsTile,
  listsTile,
  PEOPLE_PAGE_SIZE,
  peopleTile,
  requestsTile,
  templatesTile,
} from "@/lib/manage/summary";

// D37, S-6.1: the words and the "needs attention" rule of each Overview tile.

const part = (id: string, kind: "short_text" | "long_text" | "lines") => ({
  id,
  name: id,
  tag: id,
  kind,
});

function list(over: Partial<ContentList> = {}): ContentList {
  return {
    id: "l1",
    name: "Hearing types",
    parts: [part("body", "long_text")],
    items: [],
    used_by: [],
    parts_used_by: {},
    ...over,
  };
}

const item = (
  values: Record<string, string | string[]>,
  retired = false,
  id = "i"
) => ({ id, title: id, values, retired });

describe("emptyItems", () => {
  it("counts an item whose long text part has no value", () => {
    const l = list({ items: [item({}), item({ body: "Some wording" })] });
    expect(emptyItems(l)).toHaveLength(1);
  });

  it("treats whitespace as no wording", () => {
    expect(emptyItems(list({ items: [item({ body: "  \n " })] }))).toHaveLength(
      1
    );
  });

  it("does not count a retired item", () => {
    expect(emptyItems(list({ items: [item({}, true)] }))).toHaveLength(0);
  });

  it("looks only at long text parts: a short text or lines part left empty does not count", () => {
    const l = list({
      parts: [part("short", "short_text"), part("rows", "lines")],
      items: [item({})],
    });
    expect(emptyItems(l)).toHaveLength(0);
  });

  it("counts an item once however many of its long text parts are empty", () => {
    const l = list({
      parts: [part("a", "long_text"), part("b", "long_text")],
      items: [item({})],
    });
    expect(emptyItems(l)).toHaveLength(1);
  });

  it("counts an item if any one long text part is empty", () => {
    const l = list({
      parts: [part("a", "long_text"), part("b", "long_text")],
      items: [item({ a: "text" })],
    });
    expect(emptyItems(l)).toHaveLength(1);
  });
});

describe("joinAnd", () => {
  it("joins the codes of the live jurisdictions with 'and'", () => {
    expect(joinAnd([])).toBe("");
    expect(joinAnd(["ET"])).toBe("ET");
    expect(joinAnd(["ET", "IAC"])).toBe("ET and IAC");
    expect(joinAnd(["ET", "IAC", "SSCS"])).toBe("ET, IAC and SSCS");
  });
});

describe("count", () => {
  it("uses the singular for one, the plural otherwise", () => {
    expect(count(1, "thing", "things")).toBe("1 thing");
    expect(count(0, "thing", "things")).toBe("0 things");
    expect(count(2, "thing", "things")).toBe("2 things");
  });
});

describe("requestsTile", () => {
  it("is plural, and needs attention, while any wait", () => {
    expect(requestsTile(3)).toEqual({
      heading: "3 access requests waiting",
      line: "Approve or reject people asking to join.",
      attention: true,
    });
  });
  it("is singular for one", () => {
    expect(requestsTile(1).heading).toBe("1 access request waiting");
  });
  it("does not need attention at none", () => {
    expect(requestsTile(0)).toMatchObject({
      heading: "0 access requests waiting",
      attention: false,
    });
  });
});

describe("templatesTile", () => {
  it("names the first template with problems and counts them", () => {
    const tile = templatesTile([
      { name: "Decision", stage: "live", problems: [] },
      { name: "Directions", stage: "draft", problems: ["a", "b"] },
      { name: "Other", stage: "test", problems: ["c"] },
    ]);
    expect(tile).toEqual({
      heading: "3 templates · 1 live",
      line: "“Directions” has 2 problems to fix.",
      attention: true,
    });
  });
  it("says 1 problem for one", () => {
    expect(
      templatesTile([{ name: "A", stage: "draft", problems: ["x"] }]).line
    ).toBe("“A” has 1 problem to fix.");
  });
  it("is complete, and quiet, when no template has problems", () => {
    expect(templatesTile([{ name: "A", stage: "live", problems: [] }])).toEqual(
      {
        heading: "1 template · 1 live",
        line: "All templates are complete.",
        attention: false,
      }
    );
  });
});

describe("listsTile", () => {
  it("adds the items without wording, across lists, and needs attention", () => {
    const tile = listsTile([
      list({ id: "a", items: [item({}, false, "1"), item({ body: "x" })] }),
      list({ id: "b", items: [item({}, false, "2")] }),
    ]);
    expect(tile).toEqual({
      heading: "2 content lists · 2 items without wording",
      line: "Documents print nothing for them, or the box’s “when nothing is chosen” text.",
      attention: true,
    });
  });
  it("says 1 item for one", () => {
    expect(listsTile([list({ items: [item({})] })]).heading).toBe(
      "1 content list · 1 item without wording"
    );
  });
  it("is quiet when every item has its wording", () => {
    expect(listsTile([list({ items: [item({ body: "x" })] })])).toEqual({
      heading: "1 content list",
      line: "Every item has its wording.",
      attention: false,
    });
  });
});

describe("peopleTile", () => {
  const users = (pending: boolean[]) => pending.map((p) => ({ pending: p }));

  it("counts the people and those not signed in yet", () => {
    expect(
      peopleTile({
        total: 7,
        items: users([true, false, false, false, false, false, false]),
      })
    ).toEqual({
      heading: "7 people",
      line: "1 not signed in yet.",
      attention: false,
    });
  });
  it("omits the line when no one is waiting to sign in", () => {
    expect(
      peopleTile({ total: 2, items: users([false, false]) }).line
    ).toBeNull();
  });
  it("says 1 person for one", () => {
    expect(peopleTile({ total: 1, items: users([false]) }).heading).toBe(
      "1 person"
    );
  });
  it("counts not-signed-in users when the total is exactly the page size", () => {
    const items = users(
      Array.from({ length: PEOPLE_PAGE_SIZE }, (_, i) => i < 3)
    );
    expect(peopleTile({ total: PEOPLE_PAGE_SIZE, items }).line).toBe(
      "3 not signed in yet."
    );
  });
  it("leaves the line out past 100 people: the one page cannot say", () => {
    const items = users(Array.from({ length: PEOPLE_PAGE_SIZE }, () => true));
    expect(peopleTile({ total: PEOPLE_PAGE_SIZE + 1, items })).toEqual({
      heading: "101 people",
      line: null,
      attention: false,
    });
  });
});

describe("jurisdictionsTile", () => {
  it("counts the live ones and joins their codes with 'and'", () => {
    expect(
      jurisdictionsTile([
        { code: "ET", stage: "live" },
        { code: "DRAFTED", stage: "draft" },
        { code: "IAC", stage: "live" },
        { code: "TESTED", stage: "test" },
      ])
    ).toEqual({
      heading: "2 jurisdictions live",
      line: "ET and IAC",
      attention: false,
    });
  });
  it("counts a jurisdiction with no stage (an API from before stages) as live", () => {
    expect(
      jurisdictionsTile([{ code: "ET" }, { code: "IAC", stage: "draft" }])
    ).toMatchObject({ heading: "1 jurisdiction live", line: "ET" });
  });
  it("has no line when none is live", () => {
    expect(jurisdictionsTile([{ code: "X", stage: "draft" }])).toMatchObject({
      heading: "0 jurisdictions live",
      line: null,
    });
  });
});

describe("flagsTile", () => {
  it("counts the flags that are off and names the first, readably", () => {
    expect(
      flagsTile([
        { name: "dictation_enabled", value: true },
        { name: "transcript_announcements", value: false },
        { name: "multi_day_hearings", value: false },
      ])
    ).toEqual({
      heading: "2 features switched off",
      line: "Collapse court announcements",
      attention: false,
    });
  });
  it("is singular for one, and falls back to the key for a flag with no readable name", () => {
    expect(flagsTile([{ name: "some_new_flag", value: false }])).toMatchObject({
      heading: "1 feature switched off",
      line: "some_new_flag",
    });
  });
  it("counts the redesign switch like any other flag: off is off, on is on (DIAAT-547)", () => {
    expect(
      flagsTile([
        { name: "redesign", value: false },
        { name: "dictation_enabled", value: true },
      ])
    ).toMatchObject({
      heading: "1 feature switched off",
      line: "The redesign (all screens)",
    });
    expect(
      flagsTile([
        { name: "redesign", value: true },
        { name: "dictation_enabled", value: true },
      ])
    ).toMatchObject({ heading: "0 features switched off", line: null });
  });
  it("has no line when nothing is off", () => {
    expect(flagsTile([{ name: "a", value: true }])).toMatchObject({
      heading: "0 features switched off",
      line: null,
    });
  });
});

describe("flagLabel", () => {
  it("maps a known key and falls back to the key", () => {
    expect(flagLabel("transcript_announcements")).toBe(
      "Collapse court announcements"
    );
    expect(flagLabel("a_flag_nobody_has_named")).toBe(
      "a_flag_nobody_has_named"
    );
    expect(flagLabel("toString")).toBe("toString");
  });
});

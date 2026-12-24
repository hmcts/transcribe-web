import { describe, expect, it } from "vitest";
import type { ContentList } from "@/lib/admin-api";
import {
  blankPartNames,
  draftParts,
  leaveMessage,
  listChanged,
  listRowLine,
  nameTaken,
  noWordingNotice,
  printedByLine,
  unsavedPhrase,
  usedByLine,
} from "@/lib/manage/content-lists";
import { emptyItems, listsTile } from "@/lib/manage/summary";

const LIST: ContentList = {
  id: "h",
  name: "Hearing types",
  parts: [
    { id: "w", name: "Wording", tag: "Wording", kind: "long_text" },
    { id: "r", name: "Rooms", tag: "Rooms", kind: "lines" },
  ],
  items: [
    { id: "1", title: "Video", values: { w: "By video." }, retired: false },
    { id: "2", title: "Papers", values: {}, retired: false },
    { id: "3", title: "Phone", values: { w: "  " }, retired: false },
    { id: "4", title: "Old", values: {}, retired: true },
  ],
  used_by: [],
  parts_used_by: {},
};

describe("the Content lists words and rules", () => {
  it("counts the no-wording items the way the Overview does", () => {
    const empty = emptyItems(LIST);
    expect(empty.map((item) => item.title)).toEqual(["Papers", "Phone"]);
    // The Overview tile and the page read one function.
    expect(listsTile([LIST]).heading).toBe(
      "1 content list · 2 items without wording"
    );
    expect(listRowLine(LIST)).toEqual({
      items: "3 items",
      withoutWording: "2 without wording",
    });
  });

  it("says '1 item' and says nothing about wording when there is none missing", () => {
    expect(listRowLine({ ...LIST, items: [LIST.items[0]] })).toEqual({
      items: "1 item",
      withoutWording: null,
    });
  });

  it("names at most three titles in the notice and ends with an ellipsis after them", () => {
    expect(noWordingNotice([])).toBeNull();
    expect(noWordingNotice([{ title: "A" }])).toBe(
      "1 item has no wording yet: “A”. Documents print nothing for it, or the box’s “when nothing is chosen” text."
    );
    expect(
      noWordingNotice([
        { title: "A" },
        { title: "B" },
        { title: "C" },
        { title: "D" },
      ])
    ).toBe(
      "4 items have no wording yet: “A”, “B”, “C”…. Documents print nothing for them, or the box’s “when nothing is chosen” text."
    );
  });

  it("writes the used-by lines as plain text", () => {
    expect(usedByLine([])).toBe("No template uses this list yet.");
    expect(usedByLine(["A", "B"])).toBe(
      "Templates choose from this list: A, B. It can’t be deleted while they do."
    );
    expect(printedByLine(["A", "B"])).toBe(
      "Printed by “A”, “B”: it stays, and its kind can’t change."
    );
  });

  describe("listChanged", () => {
    const saved = { name: LIST.name, parts: draftParts(LIST) };
    it("is false for what is saved", () => {
      expect(listChanged(saved, LIST.name, draftParts(LIST))).toBe(false);
    });
    it("sees a new name, a new part, a rename and a new kind", () => {
      const parts = draftParts(LIST);
      expect(listChanged(saved, "Hearing type", parts)).toBe(true);
      expect(
        listChanged(saved, LIST.name, [
          ...parts,
          { name: "", kind: "short_text" },
        ])
      ).toBe(true);
      expect(
        listChanged(saved, LIST.name, [
          { ...parts[0], name: "Words" },
          parts[1],
        ])
      ).toBe(true);
      expect(
        listChanged(saved, LIST.name, [
          { ...parts[0], kind: "lines" },
          parts[1],
        ])
      ).toBe(true);
      expect(listChanged(saved, LIST.name, [parts[0]])).toBe(true);
    });
    it("does not count a tag it does not edit", () => {
      const parts = draftParts(LIST).map((part) => ({ ...part, tag: "Other" }));
      expect(listChanged(saved, LIST.name, parts)).toBe(false);
    });
  });

  it("finds blank part names (spaces count as blank)", () => {
    expect(
      blankPartNames([
        { name: "A", kind: "short_text" },
        { name: "  ", kind: "short_text" },
        { name: "", kind: "lines" },
      ])
    ).toEqual([1, 2]);
  });

  it("finds a name already taken, whatever its case, and not by the list itself", () => {
    const lists = [
      { id: "a", name: "Hearing types" },
      { id: "b", name: "Anonymity" },
    ];
    expect(nameTaken(lists, " hearing TYPES ")).toBe(true);
    expect(nameTaken(lists, "Hearing types", "a")).toBe(false);
    expect(nameTaken(lists, "Documents")).toBe(false);
  });

  it("says what would be lost", () => {
    expect(unsavedPhrase(true, false)).toBe("the name or parts of");
    expect(unsavedPhrase(false, true)).toBe("an item of");
    expect(unsavedPhrase(true, true)).toBe(
      "the name, parts or an open item of"
    );
    expect(leaveMessage("the name or parts of", "Anonymity")).toBe(
      "Your changes to the name or parts of “Anonymity” aren’t saved. If you leave now, they’re lost."
    );
  });
});

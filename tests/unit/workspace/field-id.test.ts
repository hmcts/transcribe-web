import { describe, expect, it } from "vitest";
import {
  detailsFieldHref,
  fieldDomId,
  tagFromFieldHash,
  tagFromFieldId,
} from "@/lib/workspace/field-id";

// DIAAT-541/542: the hash that takes the judge from the Decision tab to one question of Details. A tag is
// administrator text: spaces, slashes, quotes, a hyphen, a non-Latin letter must all survive.

const TAGS = [
  "Appellant",
  "Case number",
  "A/B",
  'say "x"',
  "a-b",
  "-20-",
  "f-x",
  "100%",
  "name#1?&=",
  "<script>",
  "Zażółć",
  "emoji 🙂",
  "Party1_Title",
];

describe("fieldDomId", () => {
  it("is f- and the tag, with everything but letters, digits and underscore written in hex", () => {
    expect(fieldDomId("Appellant")).toBe("f-Appellant");
    expect(fieldDomId("Case number")).toBe("f-Case-20-number");
    expect(fieldDomId("A/B")).toBe("f-A-2f-B");
    expect(fieldDomId("a-b")).toBe("f-a-2d-b");
  });

  it.each(
    TAGS
  )("is valid in an id and in a hash for %j, and round-trips", (tag) => {
    const id = fieldDomId(tag);
    // No space, no percent, nothing a URL would rewrite.
    expect(id).toMatch(/^f-[A-Za-z0-9_-]+$/);
    expect(encodeURIComponent(id)).toBe(id);
    expect(tagFromFieldId(id)).toBe(tag);
    expect(tagFromFieldHash(`#${id}`)).toBe(tag);
    expect(tagFromFieldHash(id)).toBe(tag);
  });

  it("gives different ids to different tags, including ones that look like an encoding", () => {
    const ids = TAGS.map(fieldDomId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("tagFromFieldId", () => {
  it.each([
    "",
    "#",
    "details-field-1",
    "f-",
    "f-has space",
    "f-a%20b",
    "f--zz-",
    "f-a-20",
    "f-a--b",
  ])("is null for %j", (value) => {
    expect(tagFromFieldHash(value)).toBeNull();
  });

  it("does not throw on a code point that does not exist", () => {
    expect(tagFromFieldId("f-a-ffffff-b")).toBe("a�b");
  });
});

describe("detailsFieldHref", () => {
  it("is the Details tab of the hearing with the hash", () => {
    expect(detailsFieldHref("h-1", "Case number")).toBe(
      "/hearing/h-1/details#f-Case-20-number"
    );
    expect(detailsFieldHref("current", "A")).toBe(
      "/hearing/current/details#f-A"
    );
  });
});

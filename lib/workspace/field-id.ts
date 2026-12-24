import { ROUTES } from "@/lib/routes";

// DIAAT-541, DIAAT-542: a link from the Decision tab to one question of Details, by the question's tag.
//
// The live Details form gives each control an id from its place in the template (`details-field-<n>`,
// `lib/workspace/details.ts`), not from its tag, and a tag is whatever the administrator typed: it can
// hold spaces, slashes, quotes. So the hash carries the tag in a form that is valid as an id and as a
// URL fragment with nothing to percent-encode, and Details turns it back into a tag and looks the
// control up in the template it is showing (`DetailsTab`). Nothing is read as markup or as a selector.

const PREFIX = "f-";
const SAFE = /[A-Za-z0-9_]/;

/**
 * `f-` and the tag with every character that is not a letter, digit or underscore written as `-<hex>-`
 * (a hyphen too, so the encoding has one reading): `Case number/1` is `f-Case-20-number-2f-1`.
 */
export function fieldDomId(tag: string): string {
  let out = PREFIX;
  for (const char of tag) {
    out += SAFE.test(char)
      ? char
      : `-${(char.codePointAt(0) ?? 0).toString(16)}-`;
  }
  return out;
}

/** The tag a `fieldDomId` stands for; null for a string that is not one. */
export function tagFromFieldId(id: string): string | null {
  if (!id.startsWith(PREFIX)) return null;
  const body = id.slice(PREFIX.length);
  if (!/^(?:[A-Za-z0-9_]|-[0-9a-f]{1,6}-)*$/.test(body)) return null;
  const tag = body.replace(/-([0-9a-f]{1,6})-/g, (_, hex: string) => {
    const code = Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "�";
  });
  return tag === "" ? null : tag;
}

/** The tag a URL hash (`#f-...`, with or without the `#`) names; null if it names none. */
export function tagFromFieldHash(hash: string): string | null {
  return tagFromFieldId(hash.startsWith("#") ? hash.slice(1) : hash);
}

/** Where Details is open on one question: `/hearing/<id>/details#f-<tag>`. */
export function detailsFieldHref(hearingId: string, tag: string): string {
  return `${ROUTES.workspace(hearingId, "details")}#${fieldDomId(tag)}`;
}

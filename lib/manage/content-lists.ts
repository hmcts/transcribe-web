import type {
  ContentList,
  ContentListItem,
  ContentPartKind,
  ContentPartWrite,
} from "@/lib/admin-api";
import { count, emptyItems } from "@/lib/manage/summary";

// DIAAT-564 M-4, S-6.4 (manageother-14): the words and the small rules of the Content lists
// page (P:3792-3868) as pure functions, so the page's text and its "has anything changed"
// test are checked without a browser. The copy is the prototype's and the spec's.

/** The kinds a part can have, in the order the select offers them. */
export const PART_KINDS: { value: ContentPartKind; label: string }[] = [
  { value: "short_text", label: "Short text" },
  { value: "long_text", label: "Long text" },
  { value: "lines", label: "Lines" },
];

/** The error for a list with no name: the Add a list dialog and the detail's Name field share it. */
export const ENTER_A_LIST_NAME = "Enter a name for the list";

/** What the first part of a new list is called and holds (P:3869: a "Text" part, long text). */
export const FIRST_PART: ContentPartWrite = { name: "Text", kind: "long_text" };

/** Items judges can still choose: the list of lists counts these, not the retired ones (P:3792). */
export function liveItemCount(list: Pick<ContentList, "items">): number {
  return list.items.filter((item) => !item.retired).length;
}

/**
 * The second line of a row in the list of lists: "3 items" and, if some have no wording,
 * " · 1 without wording". The amber dot beside it is decoration: these words carry it.
 */
export function listRowLine(list: ContentList): {
  items: string;
  withoutWording: string | null;
} {
  const empty = emptyItems(list).length;
  return {
    items: count(liveItemCount(list), "item", "items"),
    withoutWording: empty > 0 ? `${empty} without wording` : null,
  };
}

/**
 * The amber notice about items with no wording, or null when there are none (P:3792-3840):
 * "2 items have no wording yet: “A”, “B”. Documents print nothing for them, or the box’s
 * “when nothing is chosen” text." At most three titles are named.
 */
export function noWordingNotice(
  items: readonly Pick<ContentListItem, "title">[]
): string | null {
  const n = items.length;
  if (n === 0) return null;
  const named = items
    .slice(0, 3)
    .map((item) => `“${item.title}”`)
    .join(", ");
  return `${n === 1 ? "1 item has" : `${n} items have`} no wording yet: ${named}${
    n > 3 ? "…" : ""
  }. Documents print nothing for ${n === 1 ? "it" : "them"}, or the box’s “when nothing is chosen” text.`;
}

/** "Templates choose from this list: A, B. It can’t be deleted while they do." or the other line. */
export function usedByLine(usedBy: readonly string[]): string {
  return usedBy.length > 0
    ? `Templates choose from this list: ${usedBy.join(", ")}. It can’t be deleted while they do.`
    : "No template uses this list yet.";
}

/** "Printed by “A”, “B”: it stays, and its kind can’t change." for a part a template prints. */
export function printedByLine(printers: readonly string[]): string {
  return `Printed by ${printers.map((name) => `“${name}”`).join(", ")}: it stays, and its kind can’t change.`;
}

/** The part as the page holds it while it is edited. */
export type PartDraft = ContentPartWrite;

/** The parts of a saved list as the page holds them. */
export function draftParts(list: Pick<ContentList, "parts">): PartDraft[] {
  return list.parts.map((part) => ({ ...part }));
}

const shape = (parts: readonly PartDraft[]) =>
  JSON.stringify(
    parts.map((part) => ({
      id: part.id ?? null,
      name: part.name,
      kind: part.kind,
    }))
  );

/** Whether the name or the parts differ from what is saved (what the Save bar is for). */
export function listChanged(
  saved: { name: string; parts: readonly PartDraft[] },
  name: string,
  parts: readonly PartDraft[]
): boolean {
  return name !== saved.name || shape(parts) !== shape(saved.parts);
}

/**
 * Part names that are blank, as 0-based indexes. A part with no name has no Word box tag, so
 * saving it can only fail; it is asked for before the request is sent (AC-X7).
 */
export function blankPartNames(parts: readonly PartDraft[]): number[] {
  return parts.flatMap((part, index) =>
    part.name.trim() === "" ? [index] : []
  );
}

/** Another list of the jurisdiction with the same name (case does not matter)? */
export function nameTaken(
  lists: readonly Pick<ContentList, "id" | "name">[],
  name: string,
  exceptId?: string
): boolean {
  const wanted = name.trim().toLowerCase();
  return lists.some(
    (list) => list.id !== exceptId && list.name.trim().toLowerCase() === wanted
  );
}

/**
 * What a person is told they would lose by leaving (P:3828, P:3836): the name or parts of the
 * list, an open item, or both.
 */
export function unsavedPhrase(
  listEdited: boolean,
  itemEdited: boolean
): string {
  if (listEdited && itemEdited) return "the name, parts or an open item of";
  if (itemEdited) return "an item of";
  return "the name or parts of";
}

export function leaveMessage(phrase: string, listName: string): string {
  return `Your changes to ${phrase} “${listName}” aren’t saved. If you leave now, they’re lost.`;
}

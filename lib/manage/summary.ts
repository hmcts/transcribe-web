import type { ContentList, ContentListItem } from "@/lib/admin-api";
import type { FeatureFlag } from "@/lib/admin-feature-flags-api";
import type { AdminJurisdiction } from "@/lib/admin-jurisdictions-api";
import type { AdminUser } from "@/lib/admin-users-api";
import { flagLabel } from "@/lib/manage/flag-names";
import type { AdminTemplate } from "@/lib/templates-api";

// DIAAT-564 M-1, D37, S-6.1: the words and the "needs attention" rule of each Overview tile
// (P:3317-3329), as pure functions of what the existing endpoints return (BD-5: no new
// "summary" API). The tiles' copy is the prototype's and the spec's; a person owns it (spec
// section 5, item 5).

export interface TileText {
  /** The tile's heading (15 px). */
  heading: string;
  /** The muted line under it; null when there is nothing to say. */
  line: string | null;
  /** Shows the "To do" badge. */
  attention: boolean;
}

/** "1 thing", "2 things". */
export function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "ET", "ET and IAC", "ET, IAC and SSCS". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The items of a list that have no wording: not retired, and some part of kind `long_text`
 * has no text (P:3768). Such an item prints nothing in a document, or the box's "when nothing
 * is chosen" text. Reused by manageother-14.
 */
export function emptyItems(
  list: Pick<ContentList, "parts" | "items">
): ContentListItem[] {
  const longParts = list.parts.filter((part) => part.kind === "long_text");
  return list.items.filter((item) => {
    if (item.retired) return false;
    return longParts.some((part) => {
      const value = item.values?.[part.id];
      const text = Array.isArray(value) ? value.join("") : (value ?? "");
      return String(text).trim() === "";
    });
  });
}

/** Access requests waiting for the caller's decision. */
export function requestsTile(waiting: number): TileText {
  return {
    heading: `${count(waiting, "access request", "access requests")} waiting`,
    line: "Approve or reject people asking to join.",
    attention: waiting > 0,
  };
}

/** The jurisdiction's templates: how many, how many live, and the first with problems. */
export function templatesTile(
  templates: readonly Pick<AdminTemplate, "name" | "stage" | "problems">[]
): TileText {
  const live = templates.filter((template) => template.stage === "live").length;
  const bad = templates.find(
    (template) => (template.problems ?? []).length > 0
  );
  const problems = bad?.problems ?? [];
  return {
    heading: `${count(templates.length, "template", "templates")} · ${live} live`,
    line: bad
      ? `“${bad.name}” has ${count(problems.length, "problem", "problems")} to fix.`
      : "All templates are complete.",
    attention: Boolean(bad),
  };
}

/** The jurisdiction's content lists and the items that have no wording. */
export function listsTile(lists: readonly ContentList[]): TileText {
  const empty = lists.reduce(
    (total, list) => total + emptyItems(list).length,
    0
  );
  return {
    heading: `${count(lists.length, "content list", "content lists")}${
      empty > 0 ? ` · ${count(empty, "item", "items")} without wording` : ""
    }`,
    line:
      empty > 0
        ? "Documents print nothing for them, or the box’s “when nothing is chosen” text."
        : "Every item has its wording.",
    attention: empty > 0,
  };
}

/** How many people the first page of the people list asks for; past it, no "not signed in" count. */
export const PEOPLE_PAGE_SIZE = 100;

/**
 * The people of the jurisdiction. The "not signed in yet" line counts the `pending` users of
 * the one page asked for, so it is only right when that page holds everyone: with more than
 * `PEOPLE_PAGE_SIZE` people the line is left out rather than guessed (BD-5).
 */
export function peopleTile(page: {
  total: number;
  items: readonly Pick<AdminUser, "pending">[];
}): TileText {
  const notSignedIn =
    page.total <= PEOPLE_PAGE_SIZE
      ? page.items.filter((user) => user.pending).length
      : 0;
  return {
    heading: count(page.total, "person", "people"),
    line: notSignedIn > 0 ? `${notSignedIn} not signed in yet.` : null,
    attention: false,
  };
}

/** A jurisdiction with no `stage` (an API from before stages) is live. */
export function isLive(
  jurisdiction: Pick<AdminJurisdiction, "stage">
): boolean {
  return jurisdiction.stage === undefined || jurisdiction.stage === "live";
}

/** The jurisdictions that are live, and their codes. */
export function jurisdictionsTile(
  jurisdictions: readonly Pick<AdminJurisdiction, "code" | "stage">[]
): TileText {
  const live = jurisdictions.filter(isLive);
  return {
    heading: `${count(live.length, "jurisdiction", "jurisdictions")} live`,
    line: live.length > 0 ? joinAnd(live.map((j) => j.code)) : null,
    attention: false,
  };
}

/** The feature flags that are switched off, and the readable name of the first. */
export function flagsTile(
  flags: readonly Pick<FeatureFlag, "name" | "value">[]
): TileText {
  const off = flags.filter((flag) => !flag.value);
  return {
    heading: `${count(off.length, "feature", "features")} switched off`,
    line: off.length > 0 ? flagLabel(off[0].name) : null,
    attention: false,
  };
}

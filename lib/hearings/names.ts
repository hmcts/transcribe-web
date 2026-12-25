import { NO_REFERENCE_LABEL } from "./summary-adapter";
import type { HearingListItem } from "./types";

// Accessible names of a hearing's controls ("Select ...", "Actions for ...", "Review ...",
// "Continue decision for ..."). The visible reference stays as it is; the name a screen reader
// hears adds the date when the reference alone would not tell two hearings apart: the placeholder
// for a hearing with no case reference (every such hearing would be "No case reference"), or a
// reference that more than one hearing has. A hearing still alike after that gets "n of m".
// Pure.

/** What a ready transcript whose passage count is not known yet says: text, never a count. */
export const CHECKING_PASSAGES = "Checking passages";

type NameParts = Pick<HearingListItem, "reference" | "dateLabel">;

const key = (text: string) => text.trim().toLowerCase();

function dated(item: NameParts): string {
  return `${item.reference}, ${item.dateLabel}`;
}

/**
 * The name for a hearing seen alone: the reference, with the date when it is the placeholder.
 * `accessibleName` (set for the whole list by `withAccessibleNames`) wins where it is there.
 */
export function accessibleNameOf(
  item: NameParts & Pick<HearingListItem, "accessibleName">
): string {
  if (item.accessibleName) return item.accessibleName;
  return item.reference === NO_REFERENCE_LABEL ? dated(item) : item.reference;
}

/** The same items, each with the `accessibleName` that tells it from the others in the list. */
export function withAccessibleNames(
  items: readonly HearingListItem[]
): HearingListItem[] {
  const references = new Map<string, number>();
  for (const item of items) {
    const k = key(item.reference);
    references.set(k, (references.get(k) ?? 0) + 1);
  }
  const named = items.map((item) =>
    item.reference === NO_REFERENCE_LABEL ||
    (references.get(key(item.reference)) ?? 0) > 1
      ? dated(item)
      : item.reference
  );
  const shared = new Map<string, number>();
  for (const name of named) {
    shared.set(key(name), (shared.get(key(name)) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return items.map((item, at) => {
    const k = key(named[at]);
    const total = shared.get(k) ?? 1;
    const nth = (seen.get(k) ?? 0) + 1;
    seen.set(k, nth);
    const name = total > 1 ? `${named[at]} (${nth} of ${total})` : named[at];
    return name === item.reference ? item : { ...item, accessibleName: name };
  });
}

import {
  DECISIONS_HREF,
  HEARING_RECORDINGS_HREF,
  HEARINGS_HREF,
  hearingHref,
} from "./routes";
import type { HearingListItem } from "./types";

// DIAAT-552a: what Today picks from the hearing list. Pure.

/** How many hearings the Open hearings card shows (P:2203). */
export const OPEN_HEARINGS_LIMIT = 5;

function movedAt(item: HearingListItem): number {
  const parsed = Date.parse(item.updatedAt ?? item.date ?? "");
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * The hearings that are not Issued, most recently updated first (SD-hearings-6;
 * the prototype takes data order). Ties keep a stable order by key. Never
 * mutates `items`.
 */
export function openHearings(
  items: readonly HearingListItem[],
  limit: number = OPEN_HEARINGS_LIMIT
): HearingListItem[] {
  return items
    .filter((item) => item.status !== "issued")
    .sort((a, b) => movedAt(b) - movedAt(a) || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/**
 * The hearing whose decision the judge was last drafting (DIAAT-552a, D29,
 * P:2185): a decision of its own in draft (`decision.source` "decision"; a
 * submitted dictation is also "draft" but has nothing to resume there), not
 * issued, most recently moved first. Null when there is none, which is every
 * hearing until the decision store exists. Never mutates `items`.
 */
export function decisionDraftItem(
  items: readonly HearingListItem[]
): HearingListItem | null {
  const drafts = items.filter(
    (item) =>
      item.source === "recording" &&
      item.decision.state === "draft" &&
      item.decision.source === "decision" &&
      item.status !== "issued"
  );
  if (drafts.length === 0) return null;
  return [...drafts].sort(
    (a, b) => movedAt(b) - movedAt(a) || a.key.localeCompare(b.key)
  )[0];
}

export interface TodayLinkOptions {
  /** `redesign_hearings`: the Hearings list exists at `/hearings`. */
  hearingsListLive: boolean;
  /** The user may dictate with dictation on (the Decisions list is theirs). */
  dictationListed: boolean;
  /** `hearing_workspace`: a recording opens the workspace, not its old page. Default off. */
  workspaceOn?: boolean;
}

/**
 * Where "View all N hearings" goes. With the new list on it is `/hearings`;
 * until then it is the live list the user has (Decisions, else Recordings), so
 * the link is never a 404 (BD-hearings-8-3).
 */
export function viewAllHref(options: TodayLinkOptions): string {
  if (options.hearingsListLive) return HEARINGS_HREF;
  return options.dictationListed ? DECISIONS_HREF : HEARING_RECORDINGS_HREF;
}

/** Where an open-hearing row goes (same reason: no `/hearings` address before that list ships). */
export function openHearingHref(
  item: Pick<HearingListItem, "source" | "id">,
  options: TodayLinkOptions
): string {
  if (item.source === "dictation" && !options.hearingsListLive) {
    return DECISIONS_HREF;
  }
  return hearingHref(item, options.workspaceOn);
}

import type { Permission } from "@/lib/access/types";
import {
  NEW_HEARING_FLAGS,
  newHearingOn,
} from "@/lib/hearings/new-hearing-flags";
import { hearingsListHref } from "@/lib/hearings/routes";
import type { HearingIndexItem } from "@/lib/hearings/use-hearing-index";
import { ROUTES } from "@/lib/routes";
import { navItemsFor } from "@/lib/shell/nav";

// DIAAT-550c (shell-14): what the command palette offers and how it filters, as pure code.
// The palette (components/shell/command-palette.tsx) reads this; no address or rule is written
// in the component. Each action resolves its destination through `ROUTES` and the flags, and
// an action whose destination does not exist yet is not offered (nothing is invented before
// its page ships). No role name appears here: permissions and flags only (DIAAT-384).

type Can = (permission: Permission) => boolean;

/** The most hearings the palette lists (P:1675). */
export const MAX_HEARING_RESULTS = 6;

/** The palette's flags, by API name. */
export const PALETTE_FLAGS = [
  ...NEW_HEARING_FLAGS,
  "redesign_add_recording",
  "redesign_hearings",
] as const;

export type PaletteActionId =
  | "new-hearing"
  | "dictate"
  | "upload"
  | "all-hearings"
  | "help";

export interface PaletteAction {
  id: PaletteActionId;
  label: string;
  href: string;
}

export interface PaletteActionInput {
  can: Can;
  /** The runtime or deploy-time dictation switch (`useDictationEnabled`). */
  dictationEnabled: boolean;
  /** Whether the jurisdiction uses hearing recordings. */
  hasHearingRecordings: boolean;
  /** A flag by its API name (`useRedesignFlag`). */
  flag: (name: string) => boolean;
}

/** The legacy list a judge sees as "All hearings" until the Hearings list ships: Decisions or Recordings. */
function legacyHearingsHref({
  can,
  dictationEnabled,
  hasHearingRecordings,
}: PaletteActionInput): string | null {
  const items = navItemsFor({
    can,
    dictationEnabled,
    hasHearingRecordings,
    recordingsLabel: "",
    flag: () => false,
  });
  return (
    items.find((item) => item.id === "decisions" || item.id === "recordings")
      ?.href ?? null
  );
}

/** The actions this person may use, in the prototype's order (P:1670-1674). */
export function paletteActionsFor(input: PaletteActionInput): PaletteAction[] {
  const { can, dictationEnabled, hasHearingRecordings, flag } = input;
  const actions: PaletteAction[] = [];

  if (newHearingOn(flag)) {
    actions.push({
      id: "new-hearing",
      label: "Start a new hearing",
      href: ROUTES.newHearing,
    });
  }

  if (dictationEnabled && can("dictation.use")) {
    actions.push({
      id: "dictate",
      label: "Dictate now",
      href: flag("hearing_workspace")
        ? ROUTES.workspaceCurrent("notes")
        : ROUTES.dictate,
    });
  }

  if (can("recording.own") && hasHearingRecordings) {
    actions.push({
      id: "upload",
      label: "Upload a recording",
      href: flag("redesign_add_recording")
        ? ROUTES.addRecording
        : ROUTES.recordings,
    });
  }

  const allHearings = flag("redesign_hearings")
    ? ROUTES.hearings
    : legacyHearingsHref(input);
  if (allHearings) {
    actions.push({
      id: "all-hearings",
      label: "All hearings",
      href: allHearings,
    });
  }

  actions.push({ id: "help", label: "Help", href: ROUTES.help });
  return actions;
}

/** Actions whose label contains the query, case-insensitively; all of them for an empty query. */
export function filterActions(
  actions: readonly PaletteAction[],
  query: string
): PaletteAction[] {
  const q = query.trim().toLowerCase();
  return actions.filter(
    (action) => !q || action.label.toLowerCase().includes(q)
  );
}

/**
 * Hearings the palette may open. A hearing with no address of its own is not shown: a
 * dictation opens in a sheet on the list, and the feed gives it the list address
 * (BD-hearings-3-2), which would take a judge to the list, not to that hearing (BD-shell-14-2).
 */
export function usableHearings(
  items: readonly HearingIndexItem[]
): HearingIndexItem[] {
  const sharedListAddress = hearingsListHref("dictation");
  return items.filter(
    (item) => item.href !== "" && item.href !== sharedListAddress
  );
}

/**
 * Whether party names may be searched and shown. Hiding them per jurisdiction is D12
 * (deferred): until it exists nothing hides them, but the rule is read here so it changes in
 * one place.
 */
export function showParties(): boolean {
  return true;
}

/**
 * The hearings matching the query: case reference plus title (the title only when party names
 * are shown), case-insensitive, at most `MAX_HEARING_RESULTS`, in the feed's order (P:1668).
 * An empty query lists the first ones.
 */
export function matchHearings(
  items: readonly HearingIndexItem[],
  query: string,
  parties: boolean = showParties()
): HearingIndexItem[] {
  const q = query.trim().toLowerCase();
  return usableHearings(items)
    .filter(
      (item) =>
        !q ||
        `${item.reference}${parties ? (item.title ?? "") : ""}`
          .toLowerCase()
          .includes(q)
    )
    .slice(0, MAX_HEARING_RESULTS);
}

/** The muted text beside the reference: the title when party names are shown, else the type. */
export function hearingDetail(
  item: HearingIndexItem,
  parties: boolean = showParties()
): string {
  return (parties ? item.title : null) || item.type;
}

/** What `announce` says 400 ms after typing stops (P:1797). */
export function resultsAnnouncement(count: number): string {
  if (count === 0) return "No results";
  return count === 1 ? "1 result" : `${count} results`;
}

/** "⌘K" on Apple platforms, "Ctrl K" elsewhere (P:1566). */
export function shortcutHint(platform: string | undefined): string {
  return /mac|iphone|ipad/i.test(platform ?? "") ? "⌘K" : "Ctrl K";
}

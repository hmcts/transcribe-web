"use client";

import { useMemo } from "react";
import { hearingHref } from "./routes";
import type { HearingStatus } from "./types";
import { useHearingList } from "./use-hearing-list";

// DIAAT-548a: the feed of the command palette (shell-14). The palette is
// global and must not poll /api/hearings on every page, so it fetches only
// while it is open.

export interface HearingIndexItem {
  /** `HearingListItem.key`: ids of the two sources can collide. */
  id: string;
  reference: string;
  /** Never set in Phase 1: a dictation's title is its reference. */
  title: string | null;
  /** The hearing types, joined; empty when there are none. */
  type: string;
  status: HearingStatus;
  href: string;
}

export function useHearingIndex(enabled = false): {
  items: HearingIndexItem[];
  loading: boolean;
  /**
   * The recordings could not be loaded. Dictations are not counted: the palette does not list
   * them (BD-shell-14-2), so their failure changes nothing it shows.
   */
  failed: boolean;
} {
  const { items, loading, sources } = useHearingList({ enabled });
  const index = useMemo(
    () =>
      items.map((item) => ({
        id: item.key,
        reference: item.reference,
        title: null,
        type: item.hearingTypes.join(", "),
        status: item.status,
        href: item.open.kind === "href" ? item.open.href : hearingHref(item),
      })),
    [items]
  );
  return { items: index, loading, failed: sources.recording === "error" };
}

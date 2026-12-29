"use client";

import { Badge } from "@/components/ui/badge";
import { HEARING_STATUS_LABEL } from "@/lib/hearings/status";
import { isInFlight } from "@/lib/recording/hearing-days";
import { barPercentAt } from "@/lib/recording/progress";
import type { Hearing } from "@/lib/recording/types";
import type { WorkspaceTab } from "@/lib/workspace/tabs";

// DIAAT-556, prototype line 2341. The badge on a tab says in a word or a number what needs
// attention there, never by colour alone: a number, a percent, or the word "Needs attention". The name
// a screen reader hears always starts with the visible text (WCAG 2.5.3 Label in Name), so a
// voice user who says "Transcript 42%" or "Transcript Needs attention" reaches the link.

export interface TabBadgeModel {
  tone: "blue" | "red" | "amber";
  /** What is shown. */
  text: string;
  /** What a screen reader hears (the badge is an image to it, so the name is this); starts with `text`. */
  label: string;
}

/**
 * The Transcript badge: how far the transcription is while any day is still being prepared
 * or transcribed (the share done across the days that have not failed, each finished day
 * counting as 100, and one being transcribed what its own progress bar shows, so the tab and the
 * page never disagree), else "Needs attention" if a day failed, else how many words are to check in the days
 * read so far. Nothing when there is nothing to say.
 */
export function transcriptBadge(
  hearing: Hearing | null,
  now: Date | null = null
): TabBadgeModel | null {
  if (!hearing || hearing.days.length === 0) return null;
  const days = hearing.days;
  if (days.some(isInFlight)) {
    const counted = days.filter((day) => day.status !== "FAILED");
    const done = counted.reduce(
      (sum, day) =>
        sum +
        (day.status === "COMPLETED"
          ? 100
          : now
            ? (barPercentAt(day, now) ?? 0)
            : 0),
      0
    );
    const percent = Math.min(
      99,
      Math.max(0, Math.round(done / Math.max(1, counted.length)))
    );
    return {
      tone: "blue",
      text: `${percent}%`,
      label: `${percent}% transcribed`,
    };
  }
  if (days.some((day) => day.status === "FAILED")) {
    return {
      tone: "red",
      // The redesigned word for a current failure (docs/hearing-status-mapping.md, D3).
      text: HEARING_STATUS_LABEL.attention,
      label: `${HEARING_STATUS_LABEL.attention}, transcription did not finish`,
    };
  }
  const toCheck = days.reduce(
    (sum, day) => sum + (day.lowConfidenceSegments?.length ?? 0),
    0
  );
  if (toCheck > 0) {
    return {
      tone: "amber",
      text: String(toCheck),
      label: `${toCheck} word${toCheck === 1 ? "" : "s"} to check`,
    };
  }
  return null;
}

/** The Details badge: required answers still missing. */
export function detailsBadge(
  missing: number | undefined
): TabBadgeModel | null {
  if (!missing || missing <= 0) return null;
  return { tone: "amber", text: String(missing), label: `${missing} missing` };
}

export function badgeFor(
  tab: WorkspaceTab,
  facts: {
    hearing: Hearing | null;
    detailsMissing?: number;
    now?: Date | null;
  }
): TabBadgeModel | null {
  if (tab === "transcript") return transcriptBadge(facts.hearing, facts.now);
  if (tab === "details") return detailsBadge(facts.detailsMissing);
  return null;
}

export function TabBadge({ badge }: { badge: TabBadgeModel }) {
  return (
    <Badge
      as="span"
      variant={badge.tone}
      role="img"
      aria-label={badge.label}
      data-slot="tab-badge"
      className="ml-2 px-1.5"
    >
      {badge.text}
    </Badge>
  );
}

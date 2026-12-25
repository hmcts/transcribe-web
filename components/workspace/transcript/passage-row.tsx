"use client";

import type { ComponentProps } from "react";
import { AnnouncementRow } from "@/components/recording/transcript/announcement-row";
import { TranscriptSegment } from "@/components/recording/transcript/transcript-segment";

/**
 * One passage of a transcript (DIAAT-557, prototype 2505-2523): a grid of timestamp, body and
 * actions. It is the live `TranscriptSegment` in its `workspace` variant: the same state, the
 * same handlers and the same strings, in the prototype's layout (timestamp button, confidence
 * as text, badges that keep their border, a passage menu, the Rename speaker dialog, the
 * change history). Logic is untouched: every edit goes through the tab's `segmentAction`.
 * `/recording/jobs` keeps the legacy variant.
 */
export function PassageRow(
  props: Omit<ComponentProps<typeof TranscriptSegment>, "variant">
) {
  return <TranscriptSegment variant="workspace" {...props} />;
}

/** A run of automated announcements as one line (DIAAT-458): the live `AnnouncementRow`. */
export function AnnouncementPassage(
  props: ComponentProps<typeof AnnouncementRow>
) {
  return <AnnouncementRow {...props} />;
}

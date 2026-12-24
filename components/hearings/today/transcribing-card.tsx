"use client";

import Link from "next/link";
import { HearingStatusBadge } from "@/components/hearings/status-badge";
import { transcribingSummary } from "@/lib/hearings/today-cards";
import type { HearingListItem } from "@/lib/hearings/types";
import { useNow } from "@/lib/recording/use-now";

// DIAAT-552b: one card for a recording being transcribed (P:2204-2209). The
// words come from the live progress model (lib/recording/progress.ts): the
// estimate only when the audio length is known, the stage and parts as the
// job page words them. The prototype's pulsing dot and "We'll tell you when
// it's ready" are not copied (AC-X12, D39: no notification channel exists).

export function TranscribingCard({
  item,
  notesHref,
}: {
  item: HearingListItem;
  /** The Notes tab of the hearing, when it has one (the workspace unit provides it; absent in Phase 1). */
  notesHref?: string | null;
}) {
  // One clock for every card: lib/recording/use-now.ts runs a single interval.
  const now = useNow();
  const { percent, estimate, stage } = transcribingSummary(item, now);
  const label = `Transcription of ${item.reference}`;
  return (
    <div className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <HearingStatusBadge status="transcribing" />
        {estimate ? (
          <span className="text-xs text-muted-foreground">{estimate}</span>
        ) : null}
      </div>
      <h3 className="break-words text-base font-semibold">{item.reference}</h3>
      {stage ? (
        <p className="mt-0.5 text-sm text-muted-foreground">{stage}</p>
      ) : null}
      {/* No aria-valuenow when the length is unknown: an indeterminate bar. */}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-3 h-2 w-full overflow-hidden rounded-full border border-transparent bg-secondary forced-colors:border-[CanvasText]"
      >
        {percent !== undefined ? (
          <div
            className="h-full bg-primary motion-safe:transition-[width] motion-safe:duration-300 forced-colors:bg-[Highlight]"
            style={{ width: `${percent}%` }}
          />
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-xs text-muted-foreground">
          This updates by itself. You can leave this page; transcription carries
          on.
        </p>
        {notesHref ? (
          <Link
            href={notesHref}
            className="rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            Dictate notes meanwhile
          </Link>
        ) : null}
      </div>
    </div>
  );
}

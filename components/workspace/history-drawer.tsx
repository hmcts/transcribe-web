"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SheetBody, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useTranscriptHandle } from "@/components/workspace/transcript/transcript-handle";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useRecordingHistory } from "@/hooks/use-recording-history";
import { roleLabel } from "@/lib/access/types";
import { hasTranscript } from "@/lib/recording/hearing-days";
import {
  describeHistoryAction,
  describeOutcome,
} from "@/lib/recording/history";
import { formatTime } from "@/lib/recording/mock-data";
import {
  buildModificationHistory,
  historyKindLabel,
} from "@/lib/recording/modification-history";
import { countUnit, dayName } from "@/lib/recording/recording-label";
import type { HearingDay } from "@/lib/recording/types";
import { awaitsTranscript, changeCount } from "@/lib/workspace/about-recording";
import { useAccess } from "@/providers/access";

const SECTION_HEADING = "text-sm font-semibold";

function formatTimestamp(timestamp: string): string {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return timestamp;
  return parsed.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * One day's changes to the transcript, newest first (the live `buildModificationHistory`): when,
 * what changed, by whom, and a button to go to the passage. "Go to" is only there while the
 * Transcript tab is open, because it is the tab's player that goes.
 */
function ChangesTable({
  day,
  caption,
  onGoTo,
}: {
  day: HearingDay & { segments: NonNullable<HearingDay["segments"]> };
  caption: string;
  onGoTo?: (day: HearingDay, time: number) => void;
}) {
  const rows = useMemo(() => buildModificationHistory(day), [day]);
  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-[color:var(--bn-border,hsl(var(--border)))] py-6 text-center text-sm text-muted-foreground">
        No changes have been made to this transcript yet.
      </p>
    );
  }
  return (
    <Table>
      <TableCaption className="sr-only">{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Change</TableHead>
          <TableHead>By</TableHead>
          {onGoTo ? (
            <TableHead>
              <span className="sr-only">Go to</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => {
          const time = formatTime(row.segmentStartTime);
          const unchanged = row.before === row.after;
          return (
            <TableRow
              // Two actions can share a timestamp and a passage, so the place in the sorted list
              // is part of the key.
              key={`${row.timestamp}-${row.segmentIndex}-${index}`}
            >
              <TableCell className="whitespace-nowrap text-xs tabular-nums">
                {formatTimestamp(row.timestamp)}
              </TableCell>
              <TableCell className="min-w-40 text-sm">
                {/* The kind is words, so an edit, a roll back and an accept differ without colour. */}
                <span className="font-medium">
                  {historyKindLabel(row.kind)}
                </span>
                {unchanged ? null : (
                  <span className="block break-words">
                    <del className="text-muted-foreground">{row.before}</del>
                    {" → "}
                    <ins className="no-underline">{row.after}</ins>
                  </span>
                )}
                <span className="block text-xs text-muted-foreground">
                  Passage at {time} · {row.speaker}
                </span>
              </TableCell>
              <TableCell className="text-xs">
                {row.changedBy ?? "Unknown"}
              </TableCell>
              {onGoTo ? (
                <TableCell>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    // The name starts with the visible words (WCAG 2.5.3) and says where.
                    aria-label={`Go to passage at ${time}`}
                    onClick={() => onGoTo(day, row.segmentStartTime)}
                  >
                    Go to
                  </Button>
                </TableCell>
              ) : null}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** "Who did what": the audit history of the hearing, for a context that may read it (DIAAT-395). */
function AuditHistory({
  hearingId,
  dayLabels,
  revision,
  noun = "recording",
}: {
  hearingId: string;
  dayLabels?: Record<string, string>;
  revision: number;
  /** What the rows are about: a hearing entity with no recording says "hearing". */
  noun?: "recording" | "hearing";
}) {
  const [page, setPage] = useState(1);
  const { data, error, loading, pages } = useRecordingHistory({
    hearingId,
    page,
    revision,
    enabled: true,
  });
  return (
    <section aria-labelledby="history-audit" className="space-y-2">
      <h3 id="history-audit" className={SECTION_HEADING}>
        Who did what
      </h3>
      <p className="text-xs text-muted-foreground">
        Everything done to this {noun}: who did it, in which role, and when,
        newest first. It does not show any of the transcript.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : !data ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading the history...
        </p>
      ) : data.items.length === 0 ? (
        <p className="rounded-lg border border-[color:var(--bn-border,hsl(var(--border)))] py-6 text-center text-sm text-muted-foreground">
          Nothing has been recorded for this {noun} yet.
        </p>
      ) : (
        <>
          <Table aria-busy={loading}>
            <TableCaption className="sr-only">Audit history</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Outcome</TableHead>
                {dayLabels ? <TableHead>Day</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap text-xs tabular-nums">
                    {formatTimestamp(entry.timestamp)}
                  </TableCell>
                  <TableCell className="text-xs">
                    {entry.actor_label}
                    {entry.actor_role ? (
                      <span className="block text-muted-foreground">
                        as {roleLabel(entry.actor_role).toLowerCase()}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs">
                    {describeHistoryAction(entry.action, entry.kind)}
                  </TableCell>
                  <TableCell className="text-xs">
                    {describeOutcome(entry.outcome)}
                  </TableCell>
                  {dayLabels ? (
                    <TableCell className="whitespace-nowrap text-xs">
                      {entry.job_id ? dayLabels[entry.job_id] : undefined}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pages > 1 ? (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>
                Page {page} of {pages}
              </span>
              <span className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading || page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading || page >= pages}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </span>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * The body of the History drawer (DIAAT-556, S-3.8, workspace-8): the old "Modification history"
 * section and the audit history, in one drawer. Both come from data the page has or from the
 * existing `GET /api/hearings/<id>/history`; nothing new is asked for.
 *
 * The table of changes is built from the hearing the workspace holds, so a change made while the
 * drawer is open (a poll, a rename) shows in it. The audit table reads again as the page's
 * changes are answered (`historyRevision`, `changesAnswered`).
 *
 * `onJump` closes the drawer and then runs the jump, as in the About drawer.
 */
export function HistoryContent({
  onJump,
}: {
  onJump: (jump: () => void) => void;
}) {
  const workspace = useWorkspace();
  const handle = useTranscriptHandle();
  const { can } = useAccess();
  const hearing = workspace?.hearing ?? null;
  const loadedDayIds = workspace?.state?.loadedDayIds ?? new Set<string>();
  const days = hearing?.days ?? [];
  const severalDays = days.length > 1;
  const withTranscripts = days.filter(hasTranscript);
  // Totals over the whole hearing only once every day's transcript is here.
  const everyTranscriptLoaded = !days.some((day) =>
    awaitsTranscript(day, loadedDayIds)
  );
  const unit = countUnit(days);
  const revision =
    (workspace?.historyRevision ?? 0) + (handle?.changesAnswered ?? 0);
  const dayLabels = severalDays
    ? Object.fromEntries(days.map((day) => [day.id, dayName(day)]))
    : undefined;

  return (
    <>
      <SheetHeader>
        <SheetTitle data-drawer-title tabIndex={-1}>
          History of this hearing
        </SheetTitle>
      </SheetHeader>
      <SheetBody className="space-y-6">
        {hearing ? (
          <section aria-labelledby="history-changes" className="space-y-3">
            <h3 id="history-changes" className={SECTION_HEADING}>
              Changes to the transcript
              {everyTranscriptLoaded ? ` (${changeCount(days)})` : ""}
            </h3>
            <p className="text-xs text-muted-foreground">
              {everyTranscriptLoaded
                ? "All correction, rollback and accept-all actions taken on this transcript, newest first."
                : `Correction, rollback and accept-all actions taken on the ${unit}s whose transcript is loaded, newest first. Show another ${unit}'s transcript to include its actions.`}
            </p>
            {withTranscripts.length === 0 ? (
              <p className="rounded-lg border border-[color:var(--bn-border,hsl(var(--border)))] py-6 text-center text-sm text-muted-foreground">
                No transcript is loaded yet.
              </p>
            ) : (
              withTranscripts.map((day) => (
                <div key={day.id} className="space-y-2">
                  {severalDays ? (
                    <h4 className="text-sm font-semibold">{dayName(day)}</h4>
                  ) : null}
                  <ChangesTable
                    day={day}
                    caption={
                      severalDays
                        ? `Changes to the transcript, ${dayName(day)}`
                        : "Changes to the transcript"
                    }
                    onGoTo={
                      handle
                        ? (target, time) =>
                            onJump(() =>
                              handle.seekAndScrollToSegment(target, time)
                            )
                        : undefined
                    }
                  />
                </div>
              ))
            )}
          </section>
        ) : null}
        {can("recording.audit.read") && (hearing || workspace?.record) ? (
          <AuditHistory
            hearingId={hearing?.id ?? workspace?.hearingId ?? ""}
            dayLabels={dayLabels}
            revision={revision}
            noun={hearing ? "recording" : "hearing"}
          />
        ) : null}
      </SheetBody>
    </>
  );
}

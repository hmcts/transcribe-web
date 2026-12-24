"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { historyKindLabel } from "@/lib/recording/modification-history";
import type { CorrectionEntry } from "@/lib/recording/types";

/** "15 Jan 2026, 10:04": when a change was made, as the modification table says it. */
export function whenChanged(timestamp: string): string {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return timestamp;
  return parsed.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface PassageHistoryProps {
  /** The `id` of the heading, so the list can be named by it. */
  id: string;
  history: CorrectionEntry[];
  hasCorrections: boolean;
  onRollback?: () => Promise<void> | void;
  onRollbackToHistory?: (historyIndex: number) => Promise<void> | void;
  /** Lets the text above show where a hovered or focused change landed. */
  onHoverRange?: (range: { start: number; end: number } | null) => void;
  /** A mark or a combine is being saved: nothing is rolled back meanwhile. */
  paused?: boolean;
  /**
   * Who made the changes. The API records no identity per change, only the job's owner when it
   * is known (`job.caller`), so the name is shown only when there is one (BD-workspace-7-5).
   */
  changedBy?: string;
}

/**
 * The per-passage history (DIAAT-557, prototype 2521): each change with what it was, when and (when
 * the API says) who made it, a "Roll back to before this" on each, and one for the whole section.
 * A roll back is a request like any other and makes a new entry in this list. The roll back
 * logic is the live panel's: the same two handlers, one at a time.
 */
export function PassageHistory({
  id,
  history,
  hasCorrections,
  onRollback,
  onRollbackToHistory,
  onHoverRange,
  paused = false,
  changedBy,
}: PassageHistoryProps) {
  const [pending, setPending] = useState<number | "all" | null>(null);

  const rollbackAll = async () => {
    setPending("all");
    try {
      await onRollback?.();
    } finally {
      setPending(null);
    }
  };

  const rollbackTo = async (index: number) => {
    setPending(index);
    try {
      await onRollbackToHistory?.(index);
    } finally {
      setPending(null);
    }
  };

  return (
    <section
      aria-labelledby={id}
      data-slot="passage-history"
      className="mt-2 space-y-3 rounded-[var(--bn-r,0.375rem)] border border-border bg-muted/30 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 id={id} className="text-xs font-semibold text-muted-foreground">
          Change history
        </h4>
        {hasCorrections && onRollback ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={rollbackAll}
            disabled={pending !== null || paused}
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            Roll back whole section
          </Button>
        ) : null}
      </div>
      <ul className="space-y-2">
        {history.map((entry, index) => {
          const ranged =
            entry.startWordIndex !== undefined &&
            entry.endWordIndex !== undefined;
          return (
            <li
              key={`${entry.timestamp}-${index}`}
              className="border-t border-border pt-2 text-xs first:border-t-0 first:pt-0"
              onMouseEnter={
                ranged
                  ? () =>
                      onHoverRange?.({
                        start: entry.startWordIndex as number,
                        end: entry.endWordIndex as number,
                      })
                  : undefined
              }
              onMouseLeave={() => onHoverRange?.(null)}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span>
                  <span className="font-medium">
                    {historyKindLabel(entry.kind)}
                  </span>
                  <span className="text-muted-foreground">
                    {" · "}
                    {changedBy ? `${changedBy} · ` : ""}
                    <time dateTime={entry.timestamp}>
                      {whenChanged(entry.timestamp)}
                    </time>
                  </span>
                </span>
                {onRollbackToHistory ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => rollbackTo(index)}
                    disabled={pending !== null || paused}
                  >
                    Roll back to before this
                  </Button>
                ) : null}
              </div>
              <p className="mt-0.5 text-muted-foreground">
                <span className="line-through">
                  {entry.previousPhrase ?? entry.previousText}
                </span>
                {" → "}
                <span className="text-foreground">
                  {entry.newPhrase ?? entry.newText}
                </span>
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

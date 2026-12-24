"use client";

import { CheckCheck, Trash2, Undo2 } from "lucide-react";
import type * as React from "react";
import { Button } from "@/components/ui/button";
import { canMarkIssued } from "@/lib/hearings/actions";
import type { HearingListItem } from "@/lib/hearings/types";

// DIAAT-548b, hearings-7: the bar over the table while rows are selected
// (`.bulkbar` P:697, markup P:2259).
//
// A labelled region, not a live region: the count change is announced by the
// page's polite status line, and focus is never moved when the bar appears or
// goes (a region that appears is not announced by itself, so the page says
// "{n} selected").
//
// - Mark as issued / not issued act on the dictation rows only (D28); the two
//   buttons are not offered when the selection holds no dictation row.
// - Delete… stays in the bar, not only in a row menu, because the confirm names
//   every selected hearing (AC-X13 reads "destructive in the menu" for rows).
// - While a mark is in flight the Mark buttons are `aria-disabled` rather than
//   `disabled`, so keyboard focus is not thrown away.

export function BulkBar({
  selected,
  busy,
  onMark,
  onDelete,
  onClear,
  deleteRef,
}: {
  /** The selected rows, every page. */
  selected: readonly HearingListItem[];
  /** A bulk mark is running. */
  busy: boolean;
  onMark: (issued: boolean) => void;
  onDelete: () => void;
  onClear: () => void;
  /** The page puts focus back on Delete… when the confirm is cancelled. */
  deleteRef?: React.Ref<HTMLButtonElement>;
}) {
  if (selected.length === 0) return null;
  const canMark = selected.some(canMarkIssued);
  const canDelete = selected.some((item) => item.can.delete);

  return (
    <div
      role="region"
      aria-label="Selected hearings"
      aria-busy={busy || undefined}
      className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-[color:var(--bn-accent-soft,hsl(var(--muted)))] px-3.5 py-2.5"
    >
      <strong className="mr-1 text-sm font-semibold">
        {selected.length} selected
      </strong>
      {canMark ? (
        <>
          <Button
            type="button"
            size="sm"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onMark(true);
            }}
          >
            <CheckCheck aria-hidden="true" />
            Mark as issued
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onMark(false);
            }}
          >
            <Undo2 aria-hidden="true" />
            Mark as not issued
          </Button>
        </>
      ) : null}
      {canDelete ? (
        <Button
          ref={deleteRef}
          type="button"
          size="sm"
          variant="danger"
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
          Delete…
        </Button>
      ) : null}
      <Button type="button" size="sm" variant="ghost" onClick={onClear}>
        Clear selection
      </Button>
    </div>
  );
}

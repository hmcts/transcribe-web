"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type React from "react";
import { HearingParts } from "@/components/hearings/hearing-parts";
import {
  HearingStatusBadge,
  HearingStatusNotes,
} from "@/components/hearings/status-badge";
import { Checkbox } from "@/components/ui/checkbox";
import { FOCUS_RING } from "@/components/ui/focus";
import {
  SortHeader,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
  TableWrap,
} from "@/components/ui/table";
import type {
  PageSelection,
  SortDir,
  SortKey,
} from "@/lib/hearings/list-state";
import { accessibleNameOf, CHECKING_PASSAGES } from "@/lib/hearings/names";
import { rowSubLine } from "@/lib/hearings/sub-line";
import type { HearingListItem } from "@/lib/hearings/types";
import { updatedWhen } from "@/lib/hearings/updated-label";
import type { DayStatusNote } from "@/lib/recording/hearing-rows";
import { cn } from "@/lib/utils";

// DIAAT-548a: the table of the Hearings list (P:2261-2264, `.table` P:258-264,
// `.table-wrap` P:566). Presentational: the page owns the state.
//
// - `<caption class="sr-only">`, `<th scope="col">`, `aria-sort` on the three
//   sortable headers, the sort button inside the header, the arrow `aria-hidden`.
// - The reference cell is the row's header (`th scope="row"`) and its keyboard
//   target: a link for a row that opens an address, a button for a row that
//   opens the preview sheet.
// - Whole-row click navigates for rows that open an address, as a mouse
//   convenience only (the live jobs table does the same). The link exists for
//   keyboard and AT users; a click on any control in the row is the control's.
// - The table is the kit's (`TableWrap`, `TableHead`, `SortHeader`, `TableRowHeader`):
//   it scrolls inside its own wrapper at 320 px (AC-X10), and the wrapper is a
//   focusable, labelled region only while it overflows, so a keyboard user can
//   reach it and a table that fits adds no empty Tab stop.
// - The actions cell is a slot (`renderActions`): the row menu is hearings-6's.
//   The selection checkboxes are wired to the list state; the bulk bar that
//   uses the selection is hearings-7's.

/** What a row's progress and failure notes say, as the one note component takes them. */
function statusNotes(item: HearingListItem): DayStatusNote[] {
  const notes: DayStatusNote[] = [];
  if (item.progressNote) {
    notes.push({ text: item.progressNote, tone: "neutral" });
  }
  if (item.failureNote) {
    notes.push({ text: item.failureNote, tone: "error" });
  }
  if (item.recording.passagesPending) {
    notes.push({ text: CHECKING_PASSAGES, tone: "neutral" });
  }
  return notes;
}

const INTERACTIVE =
  "a, button, input, select, textarea, label, [role=checkbox]";

export function HearingsTable({
  items,
  caption,
  referenceLabel,
  sort,
  dir,
  onSort,
  selected,
  pageSelection,
  onToggle,
  onTogglePage,
  onOpenSheet,
  renderActions,
  now,
}: {
  items: readonly HearingListItem[];
  /** The sr-only caption, sentence ready. */
  caption: string;
  referenceLabel: string;
  sort: SortKey;
  dir: SortDir;
  onSort: (key: SortKey) => void;
  selected: ReadonlySet<string>;
  pageSelection: PageSelection;
  onToggle: (key: string, checked: boolean) => void;
  onTogglePage: (checked: boolean) => void;
  /** Open a dictation row (the preview sheet). */
  onOpenSheet: (item: HearingListItem) => void;
  /** The row menu (hearings-6). Left out, the cell is empty. */
  renderActions?: (item: HearingListItem) => React.ReactNode;
  now: Date;
}) {
  const router = useRouter();

  const sortDirection = (key: SortKey) => (sort === key ? dir : null);

  return (
    <TableWrap className="rounded-xl">
      <table className="w-full min-w-[44rem] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <TableHeader className="border-b border-border">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-10">
              <Checkbox
                className="size-6"
                checked={
                  pageSelection === "all"
                    ? true
                    : pageSelection === "some"
                      ? "indeterminate"
                      : false
                }
                onCheckedChange={(checked) => onTogglePage(checked === true)}
                aria-label="Select all hearings on this page"
              />
            </TableHead>
            <SortHeader
              direction={sortDirection("ref")}
              onSort={() => onSort("ref")}
            >
              {referenceLabel}
            </SortHeader>
            <SortHeader
              direction={sortDirection("date")}
              onSort={() => onSort("date")}
            >
              Date
            </SortHeader>
            <TableHead>Recording, notes, decision</TableHead>
            <SortHeader
              direction={sortDirection("status")}
              onSort={() => onSort("status")}
            >
              Status
            </SortHeader>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const isSelected = selected.has(item.key);
            const href = item.open.kind === "href" ? item.open.href : null;
            const updated = updatedWhen(item.updatedAt, now);
            return (
              <TableRow
                key={item.key}
                data-key={item.key}
                data-selected={isSelected ? "true" : undefined}
                onClick={
                  href
                    ? (event) => {
                        if ((event.target as Element).closest(INTERACTIVE)) {
                          return;
                        }
                        router.push(href);
                      }
                    : undefined
                }
                className={cn(
                  "last:border-0 align-top",
                  href ? "cursor-pointer" : "hover:bg-transparent",
                  isSelected && "bg-accent hover:bg-accent"
                )}
              >
                <TableCell className="align-top">
                  <Checkbox
                    className="size-6"
                    checked={isSelected}
                    onCheckedChange={(checked) =>
                      onToggle(item.key, checked === true)
                    }
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`Select ${accessibleNameOf(item)}`}
                  />
                </TableCell>
                <TableRowHeader className="align-top">
                  {href ? (
                    <Link
                      href={href}
                      className={cn(
                        "inline-flex min-h-6 items-center rounded-sm font-medium text-foreground underline-offset-4 hover:underline",
                        FOCUS_RING
                      )}
                    >
                      {item.reference}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenSheet(item)}
                      className={cn(
                        "inline-flex min-h-6 items-center rounded-sm text-left font-medium text-foreground underline-offset-4 hover:underline",
                        FOCUS_RING
                      )}
                    >
                      {item.reference}
                    </button>
                  )}
                  <div className="text-xs font-normal text-muted-foreground">
                    {rowSubLine(item)}
                  </div>
                </TableRowHeader>
                <TableCell className="align-top">{item.dateLabel}</TableCell>
                <TableCell className="align-top">
                  <HearingParts item={item} />
                </TableCell>
                <TableCell className="align-top">
                  <HearingStatusBadge status={item.status} />
                  <HearingStatusNotes notes={statusNotes(item)} />
                  {updated ? (
                    <div className="mt-1 text-xs text-muted-foreground">
                      Updated {updated}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell
                  className="text-right align-top"
                  onClick={(event) => event.stopPropagation()}
                >
                  {renderActions?.(item)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </table>
    </TableWrap>
  );
}

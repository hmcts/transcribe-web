"use client";

import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/focus";
import { Segmented, type SegmentedOption } from "@/components/ui/segmented";
import type {
  DateChip,
  SourceFilter,
  StatusFilter,
} from "@/lib/hearings/list-state";
import { statusSegmentLabel } from "@/lib/hearings/list-state";
import type { ListStateApi } from "@/lib/hearings/use-list-state";
import { cn } from "@/lib/utils";

// DIAAT-548a: the filter block of the Hearings list (P:2250-2260, `.seg`
// P:148-151). A status segmented control (the kit's `Segmented`), the search
// box, then a second row with the hearing type select, the Source select, the date chips, the date
// input when "Pick a date", and "Reset filters" only while a filter is active.
//
// Every control is one persistent element, so focus stays on the control just
// used when the list re-renders (P:2279-2283); nothing here moves it.

const FIELD_CLASS = cn(
  "h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground",
  FOCUS_RING
);

const DATE_CHIPS: readonly SegmentedOption<DateChip>[] = [
  { value: "all", label: "Any date" },
  { value: "today", label: "Today" },
  { value: "week", label: "Last 7 days" },
  { value: "pick", label: "Pick a date" },
];

const SOURCE_OPTIONS: readonly { value: SourceFilter; label: string }[] = [
  { value: "all", label: "All sources" },
  { value: "dictation", label: "Dictations" },
  { value: "recording", label: "Recordings" },
];

export function HearingsFilters({
  list,
  referenceLabel,
  fullVocabulary,
  onSourceChange,
}: {
  list: ListStateApi;
  /** What a hearing's reference is called (`useReferenceLabel`). */
  referenceLabel: string;
  /** Phase 2 only: "Ready to issue" is not offered while it would always be 0. */
  fullVocabulary: boolean;
  /** The page writes the `?type=` back to the address as well as setting the state. */
  onSourceChange: (value: SourceFilter) => void;
}) {
  const { state } = list;
  const statuses: StatusFilter[] = fullVocabulary
    ? ["all", "active", "ready", "issued"]
    : ["all", "active", "issued"];
  const statusOptions = statuses.map((value) => ({
    value,
    label: statusSegmentLabel(value),
    count: list.counts[value],
  }));
  const lowerLabel = referenceLabel.toLowerCase();

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          aria-label="Status"
          className="flex-wrap"
          options={statusOptions}
          value={state.status}
          onValueChange={list.setStatus}
        />
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={state.q}
            onChange={(event) => list.setQuery(event.target.value)}
            placeholder={`${referenceLabel} or date`}
            aria-label={`Search hearings by ${lowerLabel} or date`}
            className={cn(FIELD_CLASS, "w-full pl-9")}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {list.showTypeFilter ? (
          <>
            <label className="sr-only" htmlFor="hearings-type">
              Hearing type
            </label>
            <select
              id="hearings-type"
              value={state.type}
              onChange={(event) => list.setHearingType(event.target.value)}
              className={cn(FIELD_CLASS, "min-w-48")}
            >
              <option value="">All hearing types</option>
              {list.typeOptions.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </>
        ) : null}

        {list.showSourceFilter ? (
          <>
            <label className="sr-only" htmlFor="hearings-source">
              Source
            </label>
            <select
              id="hearings-source"
              value={state.source}
              onChange={(event) =>
                onSourceChange(event.target.value as SourceFilter)
              }
              className={cn(FIELD_CLASS, "min-w-40")}
            >
              {SOURCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </>
        ) : null}

        <Segmented
          aria-label="Hearing date"
          className="flex-wrap"
          options={DATE_CHIPS}
          value={state.date}
          onValueChange={list.setDate}
        />

        {state.date === "pick" ? (
          <>
            <label className="sr-only" htmlFor="hearings-pick">
              Date
            </label>
            <input
              id="hearings-pick"
              type="date"
              value={state.pick}
              onChange={(event) => list.setPick(event.target.value)}
              className={FIELD_CLASS}
            />
          </>
        ) : null}

        {list.filtered ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={list.resetFilters}
          >
            Reset filters
          </Button>
        ) : null}
      </div>
    </div>
  );
}

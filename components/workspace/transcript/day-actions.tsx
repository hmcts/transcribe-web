"use client";

import { Calendar, MoreHorizontal, Trash2, Volume2 } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { HearingStatusBadge } from "@/components/hearings/status-badge";
import { FileName } from "@/components/recording/file-name";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { statusOfRecording } from "@/lib/hearings/status";
import { isHearingDate } from "@/lib/recording/hearing-date";
import {
  dayLabel,
  dayReference,
  deleteName,
  sharesItsDate,
  spokenDayLabel,
} from "@/lib/recording/recording-label";
import type { HearingDay } from "@/lib/recording/types";
import { toast } from "@/lib/toast";

// The day separator and the actions on a day (DIAAT-428, 429, 557; prototype 2525-2529, 2705-2715).
// The words are the live ones where the live view already says it (parity; BD-workspace-10-1).

/** The id the Transcript heading carries, so focus has somewhere to go when a day is deleted. */
export const TRANSCRIPT_HEADING_ID = "transcript-heading";

/** After a day has gone, its buttons have gone too: put focus on the Transcript heading. */
export function focusTranscriptHeading(): void {
  requestAnimationFrame(() => {
    const heading = document.getElementById(TRANSCRIPT_HEADING_ID);
    heading?.focus({ preventScroll: false });
  });
}

/** "Listen to this day", "Listen to this recording" (two on one date), or "In the player". */
function listenLabel(day: HearingDay, selected: boolean): string {
  if (selected) return "In the player";
  return sharesItsDate(day) ? "Listen to this recording" : "Listen to this day";
}

interface DateFormProps {
  day: HearingDay;
  onSave: (hearingDate: string) => Promise<void>;
  onDone: () => void;
}

function ChangeDateForm({ day, onSave, onDone }: DateFormProps) {
  const [value, setValue] = useState(day.hearingDate);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `change-date-${day.id}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!isHearingDate(value)) {
      setError("Enter the date of the hearing.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(value);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "The date could not be changed."
      );
      setSaving(false);
      return;
    }
    toast.success("Date changed. Days are ordered by date.");
    onDone();
  };

  return (
    <form onSubmit={submit} noValidate>
      <DialogBody>
        <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium">
          Date of the hearing
        </label>
        <input
          id={inputId}
          type="date"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          disabled={saving}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="min-h-9 rounded-md border border-input bg-background px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
        />
        {error && (
          <p
            id={`${inputId}-error`}
            role="alert"
            className="mt-2 text-sm text-destructive"
          >
            {error}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={onDone}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** "Change the date of day N": the date of the hearing, then Save (prototype 2711). */
export function ChangeDateDialog({
  day,
  open,
  onOpenChange,
  onSave,
}: {
  day: HearingDay;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (hearingDate: string) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change the date of {dayReference(day)}</DialogTitle>
          <DialogDescription>
            The days of the hearing are put in order by their dates.
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so it starts from the day's own date each time. */}
        <ChangeDateForm
          day={day}
          onSave={onSave}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Change date" for the date line of a one-day hearing (there is no day separator to hold the
 * menu): a button that opens the same dialog. It keeps the live name, "Change date of day 1".
 */
export function ChangeDateButton({
  day,
  onSave,
}: {
  day: HearingDay;
  onSave: (hearingDate: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="link"
        size="sm"
        className="h-auto min-h-6 p-0 text-sm"
        aria-label={`Change date of ${dayReference(day)}`}
        onClick={() => setOpen(true)}
      >
        Change date
      </Button>
      <ChangeDateDialog
        day={day}
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) requestAnimationFrame(() => buttonRef.current?.focus());
        }}
        onSave={onSave}
      />
    </>
  );
}

/** The delete confirm: a named title and what goes (the live words, DIAAT-428, SD-24). */
export function DeleteDayDialog({
  day,
  open,
  onOpenChange,
  onDelete,
}: {
  day: HearingDay;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (next) setError(null);
        onOpenChange(next);
      }}
      title={`${deleteName(day)}?`}
      description={
        <>
          This will permanently delete the audio file and transcript of{" "}
          {dayReference(day)} (&ldquo;{day.audioFileName}&rdquo;). The
          hearing&rsquo;s other recordings are kept. This cannot be undone.
        </>
      }
      confirmLabel={sharesItsDate(day) ? "Delete recording" : "Delete day"}
      destructive
      onConfirm={async () => {
        setError(null);
        try {
          await onDelete();
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "The recording could not be deleted."
          );
          throw err;
        }
      }}
    >
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}

type Asking = "date" | "delete" | null;

interface DayOptionsProps {
  day: HearingDay;
  selected: boolean;
  onSelect?: () => void;
  onChangeDate?: (hearingDate: string) => Promise<void>;
  onDelete?: () => Promise<void>;
}

/**
 * The `⋯` menu of a day: Change date…, Listen to this day, then Delete day N… in the danger
 * style after a separator (AC-X13). A dialog opens after the menu has closed, so the menu's own
 * close-focus does not take focus back from it; when it closes, focus goes back to the `⋯`.
 */
function DayOptions({
  day,
  selected,
  onSelect,
  onChangeDate,
  onDelete,
}: DayOptionsProps) {
  const [asking, setAsking] = useState<Asking>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const afterClose = useRef<(() => void) | null>(null);
  const deleted = useRef(false);

  if (!onSelect && !onChangeDate && !onDelete) return null;

  const later = (run: () => void) => () => {
    afterClose.current = run;
  };
  const closed = (open: boolean) => {
    if (open) return;
    setAsking(null);
    if (!deleted.current) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };
  const hasOther = Boolean(onSelect || onChangeDate);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Options for ${dayReference(day)}`}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          loop
          onCloseAutoFocus={(event) => {
            const run = afterClose.current;
            if (!run) return;
            afterClose.current = null;
            event.preventDefault();
            run();
          }}
        >
          {onChangeDate ? (
            <DropdownMenuItem onSelect={later(() => setAsking("date"))}>
              <Calendar aria-hidden="true" />
              Change date…
            </DropdownMenuItem>
          ) : null}
          {onSelect ? (
            <DropdownMenuItem
              disabled={selected}
              onSelect={later(() => {
                onSelect();
                triggerRef.current?.focus();
              })}
            >
              <Volume2 aria-hidden="true" />
              {listenLabel(day, false)}
            </DropdownMenuItem>
          ) : null}
          {hasOther && onDelete ? <DropdownMenuSeparator /> : null}
          {onDelete ? (
            <DropdownMenuItem
              variant="danger"
              onSelect={later(() => setAsking("delete"))}
            >
              <Trash2 aria-hidden="true" />
              {deleteName(day)}…
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {onChangeDate ? (
        <ChangeDateDialog
          day={day}
          open={asking === "date"}
          onOpenChange={closed}
          onSave={onChangeDate}
        />
      ) : null}
      {onDelete ? (
        <DeleteDayDialog
          day={day}
          open={asking === "delete"}
          onOpenChange={closed}
          onDelete={async () => {
            await onDelete();
            deleted.current = true;
            focusTranscriptHeading();
          }}
        />
      ) : null}
    </>
  );
}

export interface DaySeparatorProps extends DayOptionsProps {}

/**
 * The day separator (prototype 2525): "Day 1 · 11 November 2026 · Recording 2 of 2 · started 14:05"
 * as an `h3`, the file and its status (live), a line, "Listen to this day", and the options menu.
 * Only a day with a transcript to listen to has the Listen button; only a hearing with
 * `multi_day_hearings` on has Change date and Delete.
 */
export function DaySeparator({
  day,
  selected,
  onSelect,
  onChangeDate,
  onDelete,
}: DaySeparatorProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/40 px-4 py-2">
      <h3
        id={`day-${day.id}-heading`}
        className="font-semibold"
        aria-label={spokenDayLabel(day)}
      >
        {dayLabel(day)}
      </h3>
      <FileName
        name={day.audioFileName}
        className="max-w-56 text-sm text-muted-foreground"
      />
      {/* The redesigned vocabulary, one word from the shared mapping (docs/hearing-status-mapping.md rows 3 to 6), the same as the Hearings list. The old JobStatusBadge stays for the live pages. */}
      <HearingStatusBadge
        status={statusOfRecording({ status: day.status }).status}
      />
      <span
        aria-hidden="true"
        className="hidden h-px min-w-6 flex-1 bg-border sm:block"
      />
      <span className="ml-auto flex items-center gap-1 sm:ml-0">
        {onSelect && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={selected}
            disabled={selected}
            onClick={onSelect}
          >
            <Volume2 aria-hidden="true" />
            {listenLabel(day, selected)}
          </Button>
        )}
        <DayOptions
          day={day}
          selected={selected}
          onSelect={onSelect}
          onChangeDate={onChangeDate}
          onDelete={onDelete}
        />
      </span>
    </div>
  );
}

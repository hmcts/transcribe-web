"use client";

import type { ComponentProps, ReactNode } from "react";
import {
  DaySelector,
  DayTranscriptNotLoaded,
  dayTranscriptId,
} from "@/components/recording/transcript/hearing-day-controls";
import { Notice } from "@/components/ui/notice";
import {
  ChangeDateButton,
  DaySeparator,
} from "@/components/workspace/transcript/day-actions";
import { DayProcessing } from "@/components/workspace/transcript/recording-states";
import { sharesItsDate } from "@/lib/recording/recording-label";
import type { HearingDay } from "@/lib/recording/types";

export { dayTranscriptId };

/**
 * The days of a transcript (DIAAT-428, 429, 457, 557). The separators, their actions (the options
 * menu, the Change date dialog, the Delete confirm) and the states of a day without a transcript
 * are workspace-10's; the day choice and the "load this day" control are still the live ones.
 */

/** The day separator and its options menu (`day-actions.tsx`). */
export function DayHeader(props: ComponentProps<typeof DaySeparator>) {
  return <DaySeparator {...props} />;
}

/** Which days are shown (all, none, one): the live `DaySelector`. */
export function DayChoice(props: ComponentProps<typeof DaySelector>) {
  return <DaySelector {...props} />;
}

/** "Change date" for the date line of a one-day hearing: opens the Change date dialog. */
export function ChangeDate(props: ComponentProps<typeof ChangeDateButton>) {
  return <ChangeDateButton {...props} />;
}

/** A day whose transcript is still to be read, being read, or that failed to read: "Load", "Try again". */
export function DayNotLoaded(
  props: ComponentProps<typeof DayTranscriptNotLoaded>
) {
  return <DayTranscriptNotLoaded {...props} />;
}

/**
 * A day of several with nothing to show: preparing or transcribing (the bar and the stages),
 * failed (the API's words), or empty. The only recording of a hearing gets the larger states in
 * `recording-states.tsx` instead.
 */
export function DayNoTranscript({ day }: { day: HearingDay }) {
  if (day.status === "PENDING" || day.status === "PROCESSING") {
    return <DayProcessing day={day} />;
  }
  if (day.status === "FAILED") {
    return (
      <div className="p-4">
        <Notice variant="red" title="We couldn’t transcribe this recording.">
          {day.errorMessage ?? "An unknown error occurred."}
        </Notice>
      </div>
    );
  }
  return (
    <p className="p-4 text-sm text-muted-foreground">
      This {sharesItsDate(day) ? "recording" : "day"}&rsquo;s transcript has no
      content to display.
    </p>
  );
}

/**
 * One keyed list for one day or several, so adding or deleting a day keeps the other days'
 * segments (and any unsaved edits) mounted; only the day headings come and go. A collapsed day is
 * hidden rather than unmounted, so it keeps its segments' state.
 */
export function DayList({
  days,
  severalDays,
  shownDays,
  renderHeader,
  renderBody,
}: {
  days: readonly HearingDay[];
  severalDays: boolean;
  shownDays: ReadonlySet<string>;
  /** Called only for a hearing of several days. */
  renderHeader: (day: HearingDay) => ReactNode;
  renderBody: (day: HearingDay) => ReactNode;
}) {
  return (
    <div className="space-y-4">
      {days.map((day) => (
        <section
          key={day.id}
          aria-labelledby={severalDays ? `day-${day.id}-heading` : undefined}
          className="border border-border rounded-lg overflow-hidden"
        >
          {severalDays && renderHeader(day)}
          <div id={dayTranscriptId(day)} hidden={!shownDays.has(day.id)}>
            {renderBody(day)}
          </div>
        </section>
      ))}
    </div>
  );
}

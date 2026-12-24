import { formatHearingDate } from "@/lib/recording/hearing-date";
import { daysAndRecordings } from "@/lib/recording/recording-label";
import type { Hearing } from "@/lib/recording/types";

// DIAAT-556 (workspace-3): the facts under the reference. In 2a: the tribunal (no party names:
// D12 defers them, and no setting says a jurisdiction shows them), the date and how many days,
// and the template of a live dictation. Venue is a Details answer and is not read here.

/** "12 November 2026", or "12 November 2026 to 14 November 2026" for days on several dates. */
export function hearingDateText(hearing: Hearing): string | null {
  const dates = hearing.days
    .map((day) => day.hearingDate)
    .filter((date) => date !== "")
    .sort((a, b) => a.localeCompare(b));
  if (dates.length === 0) return null;
  const first = formatHearingDate(dates[0]);
  const last = formatHearingDate(dates[dates.length - 1]);
  return first === last ? first : `${first} to ${last}`;
}

/** What the date line says about the days: nothing for one day, else "3 days" or "2 days, 3 recordings". */
export function dayCountText(hearing: Hearing): string | null {
  return hearing.days.length > 1 ? daysAndRecordings(hearing.days) : null;
}

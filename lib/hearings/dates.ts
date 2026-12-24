import { format, formatDistance, isSameDay, subDays } from "date-fns";
import { londonDate } from "@/lib/recording/hearing-date";

// DIAAT-548a: date helpers for the Hearings list. Pure: every function that
// needs the time takes `now`.

/**
 * The label the Decisions list gives a dictation's created time: "Today at
 * 2:30 PM", "Yesterday at ...", "3 days ago at ...", then "PP 'at' p".
 *
 * Copied, rule for rule, from `formatReadableDate` in
 * components/meetings-list.tsx, which is a local callback and is not exported
 * (that file is not edited here). Like the original it works in the browser's
 * zone. It differs in taking `now` and in returning "Unknown date" for a
 * value that is not a date, where the original would throw from `format`.
 */
export function formatReadableDate(
  date: string | null,
  now: Date = new Date()
): string {
  if (!date) return "Unknown date";
  const moment = new Date(date);
  if (Number.isNaN(moment.getTime())) return "Unknown date";
  const time = format(moment, "p");
  if (isSameDay(moment, now)) return `Today at ${time}`;
  if (isSameDay(moment, subDays(now, 1))) return `Yesterday at ${time}`;
  if (moment.getTime() > now.getTime() - 7 * 24 * 60 * 60 * 1000) {
    return `${formatDistance(moment, now, { addSuffix: true })} at ${time}`;
  }
  return format(moment, "PP 'at' p");
}

/** The calendar day (YYYY-MM-DD) of a moment, in Europe/London; null if it is not a date. */
export function londonDayOf(moment: string | null | undefined): string | null {
  if (!moment) return null;
  const parsed = new Date(moment);
  return Number.isNaN(parsed.getTime()) ? null : londonDate(parsed);
}

/** Today in Europe/London at `now`, as YYYY-MM-DD. */
export function londonToday(now: Date): string {
  return londonDate(now);
}

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days))
    .toISOString()
    .slice(0, 10);
}

/**
 * The "Last 7 days" chip: today and the six days before it, in London. The
 * live chip is the same window in the browser's zone (matchesDateFilter in
 * components/meetings-table/data-table.tsx).
 */
export function lastSevenDaysRange(now: Date): { from: string; to: string } {
  const to = londonToday(now);
  return { from: shiftDay(to, -6), to };
}

/** Whether a YYYY-MM-DD day is in the "Last 7 days" window at `now`. */
export function isInLastSevenDays(day: string | null, now: Date): boolean {
  if (!day) return false;
  const { from, to } = lastSevenDaysRange(now);
  return day >= from && day <= to;
}

/** Whether a YYYY-MM-DD day is today in London at `now`. */
export function isTodayInLondon(day: string | null, now: Date): boolean {
  return day !== null && day === londonToday(now);
}

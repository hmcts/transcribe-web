// DIAAT-543 AC 5.1.2 (P:2899-2913): when a version was made, for the Versions drawer: "Today, 11:40",
// "Yesterday, 16:22", "4 Dec 2026, 17:05". `en-GB`, 24-hour, in the judge's own time zone (the
// browser's) unless a zone is given. The month is a fixed three-letter name, not the browser's
// short form, so the line reads the same everywhere ("Sept" in some builds, "Sep" in others).

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

interface Day {
  year: number;
  month: number;
  day: number;
}

function dayIn(date: Date, timeZone: string | undefined): Day {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const read = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day") };
}

const sameDay = (a: Day, b: Day) =>
  a.year === b.year && a.month === b.month && a.day === b.day;

/** The calendar day before `day` (plain date arithmetic: a daylight-saving change cannot move it). */
function dayBefore(day: Day): Day {
  const earlier = new Date(Date.UTC(day.year, day.month - 1, day.day - 1));
  return {
    year: earlier.getUTCFullYear(),
    month: earlier.getUTCMonth() + 1,
    day: earlier.getUTCDate(),
  };
}

function timeIn(date: Date, timeZone: string | undefined): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

/**
 * `iso` as the drawer shows it. `now` and `timeZone` are for tests; the page passes neither. A value
 * that is not a date is returned as it came, never a made-up time.
 */
export function formatWhen(
  iso: string,
  now: Date = new Date(),
  timeZone?: string
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = dayIn(date, timeZone);
  const today = dayIn(now, timeZone);
  const time = timeIn(date, timeZone);
  if (sameDay(day, today)) return `Today, ${time}`;
  if (sameDay(day, dayBefore(today))) return `Yesterday, ${time}`;
  return `${day.day} ${MONTHS[day.month - 1]} ${day.year}, ${time}`;
}

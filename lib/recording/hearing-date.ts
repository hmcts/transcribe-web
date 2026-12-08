// A hearing day's date (DIAAT-428): a calendar date, YYYY-MM-DD, with no time
// or zone. No "server-only": the pages and the route handlers both use it.

const HEARING_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isHearingDate(value: string): boolean {
  const match = HEARING_DATE.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// en-CA formats as YYYY-MM-DD.
const LONDON_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
});

export function londonDate(moment: Date): string {
  return LONDON_DATE.format(moment);
}

/** Today in London, the API's default for a day with no date given. */
export function todayInLondon(): string {
  return londonDate(new Date());
}

export type MonthStyle = "long" | "short";

// Made once: a label is written for every day on every render.
const DATE_FORMAT: Record<MonthStyle, Intl.DateTimeFormat> = {
  long: new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }),
  short: new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }),
};

/** "2 November 2026", or "2 Nov 2026". Formatted in UTC: the date was parsed as UTC midnight. */
export function formatHearingDate(
  value: string,
  month: MonthStyle = "long"
): string {
  if (!isHearingDate(value)) return value;
  return DATE_FORMAT[month].format(new Date(`${value}T00:00:00Z`));
}

function dateParts(
  value: string,
  month: MonthStyle
): { day: string; month: string; year: string } {
  const parts = DATE_FORMAT[month].formatToParts(
    new Date(`${value}T00:00:00Z`)
  );
  const part = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return { day: part("day"), month: part("month"), year: part("year") };
}

export function formatHearingDates(
  first: string,
  last: string,
  month: MonthStyle = "long"
): string {
  if (first === last) return formatHearingDate(first, month);
  const whole = `${formatHearingDate(first, month)} to ${formatHearingDate(last, month)}`;
  if (!isHearingDate(first) || !isHearingDate(last)) return whole;
  const from = dateParts(first, month);
  const to = dateParts(last, month);
  if (from.year !== to.year) return whole;
  const start =
    from.month === to.month ? from.day : `${from.day} ${from.month}`;
  return `${start} to ${to.day} ${to.month} ${to.year}`;
}

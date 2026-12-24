import { format, formatDistance } from "date-fns";

// DIAAT-548a: "Updated {when}" under the status badge (P:2262). Pure: takes `now`.

/**
 * "just now", "5 minutes ago", "3 days ago", and a plain date once it is over
 * a week old. Null when the time is missing or is not a date, so the row says
 * nothing rather than "Updated Invalid Date".
 */
export function updatedWhen(
  updatedAt: string | null | undefined,
  now: Date
): string | null {
  if (!updatedAt) return null;
  const moment = new Date(updatedAt);
  if (Number.isNaN(moment.getTime())) return null;
  const age = now.getTime() - moment.getTime();
  // A clock a little ahead of the server's reads as "just now", not "in 2 minutes".
  if (age < 60_000) return "just now";
  if (age > 7 * 24 * 60 * 60 * 1000) return format(moment, "PP");
  return formatDistance(moment, now, { addSuffix: true });
}

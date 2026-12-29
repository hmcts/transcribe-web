// DIAAT-552a: the words at the top of Today. Pure: every function takes `now`.
// The hour and the day are those of Europe/London, not the browser's zone, so
// a judge travelling, or a test machine in another zone, sees the same page
// (P:2179-2180 for the thresholds).

const LONDON = "Europe/London";

export type Greeting = "Good morning" | "Good afternoon" | "Good evening";

/** The hour (0 to 23) in London at `now`. */
export function londonHour(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    hourCycle: "h23",
    timeZone: LONDON,
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return Number.isFinite(hour) ? hour : 0;
}

/** Before 12 morning, before 18 afternoon, else evening (London). */
export function greetingFor(now: Date): Greeting {
  const hour = londonHour(now);
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** "Good morning, Alice", or just "Good morning" when there is no name. */
export function greetingHeading(now: Date, name: string): string {
  const trimmed = name.trim();
  return trimmed ? `${greetingFor(now)}, ${trimmed}` : greetingFor(now);
}

/** "Wednesday, 17 December" in London. */
export function todayLabel(now: Date): string {
  return now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: LONDON,
  });
}

/** The eyebrow above the heading: "{weekday, d MMMM} · {jurisdiction name}". */
export function todayEyebrow(now: Date, jurisdictionName: string): string {
  const name = jurisdictionName.trim();
  return name ? `${todayLabel(now)} · ${name}` : todayLabel(now);
}

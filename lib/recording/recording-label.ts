import { formatHearingDate, londonDate, type MonthStyle } from "./hearing-date";
import type { DayPlace } from "./types";

export interface NamedDay extends DayPlace {
  dayNumber: number;
  hearingDate: string;
  recordingStartedAt?: string;
  recordingFileIndex?: number;
}

const LONDON_TIME = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/London",
});

function hearingDayNumber(day: NamedDay): number {
  return day.hearingDayNumber ?? day.dayNumber;
}

export function sharesItsDate(day: NamedDay): boolean {
  return (day.recordingsOnDay ?? 1) > 1;
}

export function dayName(day: NamedDay): string {
  const name = `Day ${hearingDayNumber(day)}`;
  return sharesItsDate(day)
    ? `${name}, recording ${day.recordingNumber ?? 1}`
    : name;
}

export function dayReference(day: NamedDay): string {
  return `d${dayName(day).slice(1)}`;
}

// Starts with the button's own words, so speech input finds it (WCAG 2.5.3).
export function deleteName(day: NamedDay): string {
  return sharesItsDate(day)
    ? `Delete recording ${day.recordingNumber ?? 1} of day ${hearingDayNumber(day)}`
    : `Delete day ${hearingDayNumber(day)}`;
}

// A recording uploaded a day late before DIAAT-459 has its upload's date: a
// start on another date names that date, so it is not read as the day's.
export function startTime(
  day: {
    hearingDate: string;
    recordingStartedAt?: string;
  },
  month: MonthStyle = "long"
): string | undefined {
  if (!day.recordingStartedAt) return undefined;
  const started = new Date(day.recordingStartedAt);
  if (Number.isNaN(started.getTime())) return undefined;
  const time = LONDON_TIME.format(started);
  const on = londonDate(started);
  return on === day.hearingDate
    ? time
    : `${formatHearingDate(on, month)}, ${time}`;
}

function labelParts(day: NamedDay): string[] {
  const parts = [
    `Day ${hearingDayNumber(day)}`,
    formatHearingDate(day.hearingDate),
  ];
  if (sharesItsDate(day)) {
    parts.push(
      `Recording ${day.recordingNumber ?? 1} of ${day.recordingsOnDay}`
    );
  }
  const started = startTime(day);
  if (started) parts.push(`started ${started}`);
  if (day.recordingFileIndex) parts.push(`file ${day.recordingFileIndex + 1}`);
  return parts;
}

export function dayLabel(day: NamedDay): string {
  return labelParts(day).join(" · ");
}

// Commas, as screen readers read "·" out.
export function spokenDayLabel(day: NamedDay): string {
  return labelParts(day).join(", ");
}

export type CountUnit = "day" | "recording";

export function countUnit(days: readonly { hearingDate: string }[]): CountUnit {
  return new Set(days.map((day) => day.hearingDate)).size < days.length
    ? "recording"
    : "day";
}

export function counted(count: number, unit: CountUnit): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function daysAndRecordings(
  days: readonly { hearingDate: string }[]
): string {
  const dates = new Set(days.map((day) => day.hearingDate)).size;
  return dates < days.length
    ? `${counted(dates, "day")}, ${counted(days.length, "recording")}`
    : counted(days.length, "day");
}

import { todayInLondon } from "./hearing-date";
import { spokenDayLabel } from "./recording-label";
import type {
  DayPlace,
  Hearing,
  HearingDay,
  HearingSummary,
  TranscriptionJob,
  TranscriptSegment,
} from "./types";

// The days of a hearing on its page (DIAAT-428), kept in the API's order: by
// hearing date, then by when the recording started (DIAAT-459: as its file
// name says, else when it was uploaded), then file index, upload time and id.

export function isInFlight(day: TranscriptionJob): boolean {
  return day.status === "PENDING" || day.status === "PROCESSING";
}

export function hasTranscript(
  day: HearingDay
): day is HearingDay & { segments: TranscriptSegment[] } {
  return day.status === "COMPLETED" && day.segments !== undefined;
}

function startedOrUploaded(day: HearingDay): number {
  const started = day.recordingStartedAt
    ? new Date(day.recordingStartedAt).getTime()
    : Number.NaN;
  return Number.isNaN(started) ? new Date(day.uploadedAt).getTime() : started;
}

function compareDays(a: HearingDay, b: HearingDay): number {
  if (a.hearingDate !== b.hearingDate) {
    return a.hearingDate < b.hearingDate ? -1 : 1;
  }
  const started = startedOrUploaded(a) - startedOrUploaded(b);
  if (started !== 0) return started;
  const file = (a.recordingFileIndex ?? 0) - (b.recordingFileIndex ?? 0);
  if (file !== 0) return file;
  const uploaded =
    new Date(a.uploadedAt).getTime() - new Date(b.uploadedAt).getTime();
  if (uploaded !== 0) return uploaded;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// For days already in order; places them as the API's places_of does.
export function placesOf(
  days: readonly { hearingDate: string }[]
): Required<DayPlace>[] {
  const perDate = new Map<string, number>();
  for (const day of days) {
    perDate.set(day.hearingDate, (perDate.get(day.hearingDate) ?? 0) + 1);
  }
  let dateNumber = 0;
  let recordingNumber = 0;
  let previous: string | undefined;
  return days.map((day) => {
    if (day.hearingDate !== previous) {
      dateNumber += 1;
      recordingNumber = 0;
      previous = day.hearingDate;
    }
    recordingNumber += 1;
    return {
      hearingDayNumber: dateNumber,
      recordingNumber,
      recordingsOnDay: perDate.get(day.hearingDate) ?? 1,
    };
  });
}

// An API from before DIAAT-459 places no day by its date: neither does the
// page then, so its labels stay as the API numbers them.
function numbered(hearing: Hearing, days: HearingDay[]): Hearing {
  const byDate = hearing.days.some((day) => day.hearingDayNumber !== undefined);
  const places = placesOf(days);
  return {
    ...hearing,
    days: days.map((day, index) => ({
      ...day,
      dayNumber: index + 1,
      ...(byDate ? places[index] : {}),
    })),
  };
}

/** The day's job as the API now has it, in the day's place. */
export function withJob(hearing: Hearing, job: TranscriptionJob): Hearing {
  return {
    ...hearing,
    days: hearing.days.map((day) =>
      day.id === job.id
        ? {
            ...job,
            hearingId: day.hearingId,
            hearingDate: day.hearingDate,
            dayNumber: day.dayNumber,
            hearingDayNumber: day.hearingDayNumber,
            recordingNumber: day.recordingNumber,
            recordingsOnDay: day.recordingsOnDay,
            recordingStartedAt:
              job.recordingStartedAt ?? day.recordingStartedAt,
            recordingFileIndex:
              job.recordingFileIndex ?? day.recordingFileIndex,
          }
        : day
    ),
  };
}

/**
 * The hearing as read again without transcripts (DIAAT-457), each day keeping
 * the transcript this page has already loaded for it.
 */
export function withLoadedTranscripts(next: Hearing, loaded: Hearing): Hearing {
  const before = new Map(loaded.days.map((day) => [day.id, day]));
  return {
    ...next,
    days: next.days.map((day) => {
      const previous = before.get(day.id);
      if (day.segments !== undefined || !previous || !hasTranscript(previous)) {
        return day;
      }
      return {
        ...day,
        segments: previous.segments,
        accuracy: previous.accuracy,
        lowConfidenceSegments: previous.lowConfidenceSegments,
      };
    }),
  };
}

/** The hearing with a day just added to it, in its place. */
export function withNewDay(hearing: Hearing, job: TranscriptionJob): Hearing {
  const day: HearingDay = {
    ...job,
    hearingId: hearing.id,
    hearingDate: job.hearingDate ?? todayInLondon(),
    dayNumber: 0,
  };
  return numbered(
    hearing,
    [...hearing.days.filter((d) => d.id !== job.id), day].sort(compareDays)
  );
}

/** The hearing with a day's transcript let go, as if not loaded yet. */
export function withoutTranscript(hearing: Hearing, dayId: string): Hearing {
  return {
    ...hearing,
    days: hearing.days.map((day) =>
      day.id === dayId
        ? {
            ...day,
            segments: undefined,
            accuracy: undefined,
            lowConfidenceSegments: undefined,
          }
        : day
    ),
  };
}

/** The hearing without a day just deleted, the others renumbered. */
export function withoutDay(hearing: Hearing, dayId: string): Hearing {
  return numbered(
    hearing,
    hearing.days.filter((day) => day.id !== dayId)
  );
}

/**
 * The days in the order and with the dates of the API's summary of the
 * hearing (as a date change answers), or null if it has a day this page has
 * not loaded (added elsewhere): the page must then load the hearing again.
 */
export function withSummaryDates(
  hearing: Hearing,
  summary: HearingSummary
): Hearing | null {
  const loaded = new Map(hearing.days.map((day) => [day.id, day]));
  const days: HearingDay[] = [];
  for (const entry of summary.days) {
    const day = loaded.get(entry.jobId);
    if (!day) return null;
    days.push({
      ...day,
      hearingDate: entry.hearingDate,
      dayNumber: entry.dayNumber,
      hearingDayNumber: entry.hearingDayNumber,
      recordingNumber: entry.recordingNumber,
      recordingsOnDay: entry.recordingsOnDay,
    });
  }
  return { ...hearing, status: summary.status, days };
}

// Which days of a hearing of several days are expanded (DIAAT-429): every
// day, none, or the one with this id.
export const ALL_DAYS = "all";
export const NO_DAYS = "none";
export type DaySelection = typeof ALL_DAYS | typeof NO_DAYS | (string & {});

/** "Day 1, 11 November 2026, Recording 2 of 2, started 14:05 (day1pm.mp3)" */
export function dayOptionLabel(day: HearingDay): string {
  return `${spokenDayLabel(day)} (${day.audioFileName})`;
}

/** The ids of the days expanded: every day once the one chosen has gone. */
export function shownDayIds(
  days: HearingDay[],
  selection: DaySelection
): Set<string> {
  if (selection === NO_DAYS) return new Set();
  if (selection !== ALL_DAYS && days.some((day) => day.id === selection)) {
    return new Set([selection]);
  }
  return new Set(days.map((day) => day.id));
}

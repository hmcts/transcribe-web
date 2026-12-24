import { isAnnouncement } from "@/lib/recording/announcements";
import { hasTranscript } from "@/lib/recording/hearing-days";
import type { Hearing, HearingDay } from "@/lib/recording/types";

/**
 * What the About this recording drawer and the History drawer read from the hearing the workspace
 * holds (DIAAT-557, DIAAT-556). Nothing here asks the API for anything: both drawers are read from
 * data the page already has, and the audit table from `GET /api/hearings/<id>/history`.
 */

/**
 * The day the drawer is about: the one the player is on, else the first with a transcript, else
 * the first day. A day deleted while the drawer is open falls back the same way.
 */
export function drawerDay(
  hearing: Hearing,
  activeDayId: string | undefined
): HearingDay | undefined {
  return (
    hearing.days.find((day) => day.id === activeDayId) ??
    hearing.days.find(hasTranscript) ??
    hearing.days[0]
  );
}

export interface DrawerSpeaker {
  name: string;
  color: string;
  /** A passage of this speaker's: the API renames a speaker through one of their passages. */
  segmentId: string;
}

/**
 * The speakers of a day in the order they first speak. An announcement is not a person (DIAAT-458)
 * and is left out, so it can neither be named nor renamed here.
 */
export function speakersOf(day: HearingDay): DrawerSpeaker[] {
  const seen = new Map<string, DrawerSpeaker>();
  for (const segment of day.segments ?? []) {
    if (isAnnouncement(segment) || seen.has(segment.speaker)) continue;
    seen.set(segment.speaker, {
      name: segment.speaker,
      color: segment.speakerColor,
      segmentId: segment.id,
    });
  }
  return [...seen.values()];
}

/** The passages of a day; announcements are not passages of the hearing (DIAAT-458). */
export function passageCount(day: HearingDay): number {
  return (day.segments ?? []).filter((segment) => !isAnnouncement(segment))
    .length;
}

/**
 * How many changes the days with a transcript hold, as the old section's cheap count did: the
 * length of each passage's history, with no flatten and sort.
 */
export function changeCount(days: readonly HearingDay[]): number {
  return days
    .filter(hasTranscript)
    .reduce(
      (total, day) =>
        total +
        day.segments.reduce(
          (sum, segment) => sum + (segment.correctionHistory?.length ?? 0),
          0
        ),
      0
    );
}

/** A day still to be read in full: the totals over the hearing wait for it. */
export function awaitsTranscript(
  day: HearingDay,
  loadedDayIds: ReadonlySet<string>
): boolean {
  return (
    day.status === "COMPLETED" &&
    day.segments === undefined &&
    !loadedDayIds.has(day.id)
  );
}

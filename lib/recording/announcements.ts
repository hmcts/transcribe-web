import type { AnnouncementLine, TranscriptSegment } from "./types";

/**
 * DIAAT-458: how a transcript shows automated announcements (the message a
 * conferencing platform repeats while people wait). The API marks the sections
 * that are announcements; here consecutive ones become one row, whoever the
 * "speaker" was and whichever part of a long recording they fell in.
 */
export type TranscriptRow =
  | { announcements: TranscriptSegment[] }
  | {
      segment: TranscriptSegment;
      // The sections it can be combined with: none across an announcement.
      previous?: TranscriptSegment;
      next?: TranscriptSegment;
    };

export function isAnnouncement(segment: TranscriptSegment | undefined) {
  return segment?.kind === "announcement";
}

export function transcriptRows(segments: TranscriptSegment[]): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  segments.forEach((segment, index) => {
    const before = segments[index - 1];
    const after = segments[index + 1];
    if (!isAnnouncement(segment)) {
      rows.push({
        segment,
        previous: isAnnouncement(before) ? undefined : before,
        next: isAnnouncement(after) ? undefined : after,
      });
      return;
    }
    const last = rows[rows.length - 1];
    if (last && "announcements" in last && isAnnouncement(before)) {
      last.announcements.push(segment);
    } else {
      rows.push({ announcements: [segment] });
    }
  });
  return rows;
}

/** One time an announcement was heard, and how to tell the API which one. */
export interface HeardLine extends AnnouncementLine {
  segmentId: string;
  // Its place among the times its section was heard; undefined when the
  // section is a single line, which is then marked as a whole.
  phraseIndex: number | undefined;
}

export function heardLines(segments: TranscriptSegment[]): HeardLine[] {
  return (
    segments
      .flatMap((segment) => {
        const repeats = segment.repeats ?? [
          {
            text: segment.correctedText ?? segment.text,
            startTime: segment.startTime,
            endTime: segment.startTime + segment.duration,
            known: true,
          },
        ];
        return repeats.map((line, index) => ({
          ...line,
          segmentId: segment.id,
          phraseIndex: repeats.length > 1 ? index : undefined,
        }));
      })
      // In time order, which the sections' order is not when two overlap.
      .sort((a, b) => a.startTime - b.startTime)
  );
}

/** The id of the row a section is shown in: its own, or that of the run it is folded into. */
export function rowIdOf(
  segments: TranscriptSegment[],
  segment: TranscriptSegment
): string {
  const run = transcriptRows(segments).find(
    (row) => "announcements" in row && row.announcements.includes(segment)
  );
  return run && "announcements" in run ? run.announcements[0].id : segment.id;
}

export function timesHeard(segments: TranscriptSegment[]): number {
  return segments.reduce(
    (total, segment) =>
      total + (segment.repeatCount ?? segment.repeats?.length ?? 1),
    0
  );
}

/** When a run of announcement sections ends: the latest end of any of them. */
export function runEnd(segments: TranscriptSegment[]): number {
  return segments.reduce(
    (latest, segment) => Math.max(latest, segment.startTime + segment.duration),
    segments[0].startTime
  );
}

/** "45s", "9m 47s": the length of a run of announcements, as the time column shows it. */
export function formatLength(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return `${whole}s`;
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

/** The same length in words, for a screen reader: "9 minutes 47 seconds". */
export function spokenLength(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  const parts: string[] = [];
  if (minutes) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  if (rest || !minutes) parts.push(`${rest} second${rest === 1 ? "" : "s"}`);
  return parts.join(" ");
}

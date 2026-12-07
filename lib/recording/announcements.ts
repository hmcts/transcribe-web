import type { AnnouncementLine, TranscriptSegment } from "./types";

/**
 * DIAAT-458: consecutive announcement sections are one row, whoever the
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

// Not the first section's start, nor the last one's end: sections can overlap,
// so a later one can start first and an earlier one can outlast it.
export function runStart(segments: TranscriptSegment[]): number {
  return segments.reduce(
    (earliest, segment) => Math.min(earliest, segment.startTime),
    segments[0].startTime
  );
}

export function runEnd(segments: TranscriptSegment[]): number {
  return segments.reduce(
    (latest, segment) => Math.max(latest, segment.startTime + segment.duration),
    segments[0].startTime
  );
}

// A passage marked by hand can be long, and a control named with all of it is
// read out in full.
export function opening(text: string, words = 12): string {
  const all = text.trim().split(/\s+/);
  return all.length > words ? `${all.slice(0, words).join(" ")}…` : text;
}

export function formatLength(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return `${whole}s`;
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

export function spokenLength(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  const parts: string[] = [];
  if (minutes) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  if (rest || !minutes) parts.push(`${rest} second${rest === 1 ? "" : "s"}`);
  return parts.join(" ");
}

import type { TranscriptSegment } from "@/lib/recording/types";

// DIAAT-458: made-up transcript sections with a waiting-room announcement.
export const WORDING = "Waiting for the conference host to join.";

export function speech(
  id: string,
  startTime: number,
  overrides: Partial<TranscriptSegment> = {}
): TranscriptSegment {
  return {
    id,
    speaker: "Speaker 1",
    speakerColor: "#000000",
    text: `Said in ${id}.`,
    startTime,
    duration: 4,
    ...overrides,
  };
}

/** A section of `times` announcements, one every 15 seconds from `startTime`. */
export function announcements(
  id: string,
  startTime: number,
  times: number,
  overrides: Partial<TranscriptSegment> = {}
): TranscriptSegment {
  return {
    id,
    speaker: "Speaker 0",
    speakerColor: "#000000",
    text: Array(times).fill(WORDING).join(" "),
    startTime,
    duration: (times - 1) * 15 + 3,
    kind: "announcement",
    repeatCount: times,
    repeats: Array.from({ length: times }, (_, position) => ({
      text: WORDING,
      startTime: startTime + position * 15,
      endTime: startTime + position * 15 + 3,
      known: true,
    })),
    ...overrides,
  };
}

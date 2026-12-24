import type { AskSource } from "@/lib/ask/answer";
import { isAnnouncement } from "@/lib/recording/announcements";
import { hasUnsureWords, shownPieces } from "@/lib/recording/display-runs";
import type { HearingDay } from "@/lib/recording/types";
import { DEFAULT_WORD_THRESHOLD } from "@/lib/recording/words-to-check";

type Segment = NonNullable<HearingDay["segments"]>[number];

/** Where an answer's source is in the hearing. */
export interface AskPassage {
  dayId: string;
  segmentId: string;
  time: number;
}

export function passageOf(source: AskSource): AskPassage {
  return {
    dayId: source.dayId,
    segmentId: source.segmentId,
    time: source.startTime,
  };
}

/** Combined into another section since, a passage is in the one that holds its time. */
export function segmentOf(
  segments: Segment[],
  passage: AskPassage
): Segment | undefined {
  return (
    segments.find((s) => s.id === passage.segmentId) ??
    segments.find(
      (s) =>
        passage.time >= s.startTime && passage.time < s.startTime + s.duration
    )
  );
}

/** What the next speaker said after a passage: "play her answer". Null when nobody else spoke. */
export function replyTo(day: HearingDay, source: AskSource): AskSource | null {
  const said = (day.segments ?? []).filter((s) => !isAnnouncement(s));
  const asked = segmentOf(said, passageOf(source));
  const reply =
    asked &&
    said
      .slice(said.indexOf(asked) + 1)
      .find((s) => s.speaker !== asked.speaker);
  if (!reply) return null;
  // The API's threshold is a percentage; the words are marked by a ratio.
  const threshold = day.accuracy
    ? day.accuracy.confidenceThreshold / 100
    : DEFAULT_WORD_THRESHOLD;
  return {
    n: 1,
    dayId: day.id,
    day: source.day,
    segmentId: reply.id,
    startTime: reply.startTime,
    speaker: reply.speaker,
    text: shownPieces(reply)
      .map((piece) => piece.text)
      .join(" "),
    checkWords:
      hasUnsureWords(reply, threshold) ||
      (day.lowConfidenceSegments ?? []).some(
        (item) =>
          item.startTime === reply.startTime && item.speaker === reply.speaker
      ),
  };
}

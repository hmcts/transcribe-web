const SPEAKER_COLORS = [
  "#6d28d9",
  "#1d4ed8",
  "#065f46",
  "#92400e",
  "#9f1239",
  "#374151",
];

/** A speaker's colour, the same wherever they're shown: in the browser as on the server. */
export function colorForSpeaker(speaker: string): string {
  let hash = 0;
  for (let i = 0; i < speaker.length; i++) {
    hash = (hash * 31 + speaker.charCodeAt(i)) >>> 0;
  }
  return SPEAKER_COLORS[hash % SPEAKER_COLORS.length];
}

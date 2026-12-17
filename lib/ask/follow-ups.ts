/**
 * A follow-up answered in the panel, from what it already has (DIAAT-535,
 * 4.5.2): "play that", "show me it" and "again" go to the last answer's first
 * source, and "play his answer" plays the answer to the passage just shown.
 * Nothing is asked of the API, so nothing is counted towards its limit.
 */
export type FollowUp = "play" | "show" | "reply";

/** What became of a question: null if it isn't a follow-up, else why it couldn't be followed, or null if it was. */
export type FollowedUp = { problem: string | null } | null;

const FOLLOW_UPS: Record<string, FollowUp> = {
  "play that": "play",
  "play it": "play",
  "play that again": "play",
  "play it again": "play",
  again: "play",
  "show me it": "show",
  "show me that": "show",
  "play his answer": "reply",
  "play her answer": "reply",
  "play their answer": "reply",
};

export function followUpOf(question: string): FollowUp | null {
  const asked = question
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return FOLLOW_UPS[asked] ?? null;
}

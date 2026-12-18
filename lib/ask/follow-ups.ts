/**
 * A follow-up answered in the panel, from what it already has (DIAAT-535,
 * 4.5.2): "play that" and "show me it" go to the last answer's first source,
 * "again" goes again to the passage last gone to, as it went, and "play his
 * answer" plays the answer to the passage just shown. Said with "please",
 * "can you" or a closing "again", it's the same follow-up. Nothing is asked of
 * the API, so nothing is counted towards its limit.
 */
export type FollowUp = "play" | "show" | "again" | "reply";

/** What became of a question: null if it isn't a follow-up, else why it couldn't be followed, or null if it was. */
export type FollowedUp = { problem: string | null } | null;

const FOLLOW_UPS = new Map<string, FollowUp>([
  ["play that", "play"],
  ["play it", "play"],
  ["again", "again"],
  ["show me it", "show"],
  ["show me that", "show"],
  ["play his answer", "reply"],
  ["play her answer", "reply"],
  ["play their answer", "reply"],
]);

const ELLIPSIS = String.fromCodePoint(0x2026);

export function followUpOf(question: string): FollowUp | null {
  const asked = question
    .toLowerCase()
    .replaceAll(ELLIPSIS, " ")
    .replace(/[.,!?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:please )?(?:(?:can|could|would|will) you )?(?:please )?/, "")
    .replace(/ please$/, "")
    .replace(/^(.+) again$/, "$1");
  return FOLLOW_UPS.get(asked) ?? null;
}

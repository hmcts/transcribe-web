/** Answered in the panel, so none is counted towards the API's limit (DIAAT-535). */
export type FollowUp = "play" | "show" | "again" | "reply";

/** null: not a follow-up. A null problem: it was followed. */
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

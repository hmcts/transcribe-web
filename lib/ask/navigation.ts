/**
 * A question that asks to be taken somewhere in the hearing (DIAAT-535): it's
 * answered as any other, then the page goes to the answer's first source,
 * playing it for "play" and "listen to".
 */
const PLAY = ["play", "listen to"];
const SHOW = ["go to", "take me to", "jump to", "skip to", "show me"];

/** Whether `question` asks to play a moment, to be shown it, or neither. */
export function goesTo(question: string): "play" | "show" | null {
  const asked = question.trim().toLowerCase().replace(/\s+/g, " ");
  const startsWith = (phrase: string) =>
    asked.startsWith(phrase) &&
    !/[\p{L}\p{N}]/u.test(asked.charAt(phrase.length));
  if (PLAY.some(startsWith)) return "play";
  if (SHOW.some(startsWith)) return "show";
  return null;
}

const PLAY = ["play", "listen to"];
const SHOW = ["go to", "take me to", "jump to", "skip to", "show me"];

export function goesTo(question: string): "play" | "show" | null {
  const asked = question.trim().toLowerCase().replace(/\s+/g, " ");
  const startsWith = (phrase: string) =>
    asked.startsWith(phrase) &&
    !/[\p{L}\p{N}]/u.test(asked.charAt(phrase.length));
  if (PLAY.some(startsWith)) return "play";
  if (SHOW.some(startsWith)) return "show";
  return null;
}

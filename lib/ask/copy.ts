import { type AskSource, type AskTag, TAG_LABELS } from "@/lib/ask/answer";
import { type AnswerPart, blocksOf, sourcesCited } from "@/lib/ask/citations";
import { formatTime } from "@/lib/recording/mock-data";

const OPEN_QUOTE = String.fromCodePoint(0x201c);
const CLOSE_QUOTE = String.fromCodePoint(0x201d);

export const CHECK_WORDS = "Check words";
export const WORDS_TO_CHECK =
  "Some sources have words we weren't sure about. Listen before you rely on them.";

export function answerToCopy(
  text: string,
  sources: readonly AskSource[],
  severalDays: boolean,
  tag?: AskTag
): string {
  const shown = (part: AnswerPart) => {
    if (part.kind === "text") return part.text;
    const named = sourcesCited(part.ranges, sources);
    if (named.length === 0) return part.written;
    return named.map((source) => `[${sources.indexOf(source) + 1}]`).join("");
  };
  const line = (parts: readonly AnswerPart[]) =>
    parts.map(shown).join("").replace(/\s+/g, " ").trim();
  const answer = blocksOf(text)
    .map((block) =>
      block.kind === "paragraph"
        ? line(block.parts)
        : block.items
            .map(
              (item, index) =>
                `${block.ordered ? `${index + 1}.` : "-"} ${line(item)}`
            )
            .join("\n")
    )
    .join("\n\n");
  const tagged = tag ? `${TAG_LABELS[tag]}\n\n${answer}` : answer;
  if (sources.length === 0) return tagged;
  const listed = sources.map((source, index) => {
    const day = severalDays && source.day ? ` on ${source.day}` : "";
    const check = source.checkWords ? ` (${CHECK_WORDS})` : "";
    return `[${index + 1}] ${source.speaker}, ${formatTime(source.startTime)} into the recording${day}: ${OPEN_QUOTE}${source.text}${CLOSE_QUOTE}${check}`;
  });
  const note =
    tag !== "for_you_to_decide" && sources.some((source) => source.checkWords)
      ? [WORDS_TO_CHECK]
      : [];
  return [tagged, "", "Sources", ...note, ...listed].join("\n");
}

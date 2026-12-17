import type { AskSource } from "@/lib/ask/answer";
import {
  type AnswerPart,
  blocksOf,
  sourcesCited,
  whenSaid,
} from "@/lib/ask/citations";

const OPEN_QUOTE = String.fromCodePoint(0x201c);
const CLOSE_QUOTE = String.fromCodePoint(0x201d);

/**
 * An answer to copy (DIAAT-537): its text with each citation numbered as the
 * panel shows it, then its sources by the same numbers, each with its speaker,
 * when it was said and its words.
 */
export function answerToCopy(
  text: string,
  sources: readonly AskSource[],
  severalDays: boolean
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
  if (sources.length === 0) return answer;
  const listed = sources.map(
    (source, index) =>
      `[${index + 1}] ${source.speaker}, ${whenSaid(source, severalDays)}: ${OPEN_QUOTE}${source.text}${CLOSE_QUOTE}`
  );
  return `${answer}\n\nSources\n${listed.join("\n")}`;
}

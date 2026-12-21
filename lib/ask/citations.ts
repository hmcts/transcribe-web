import type { AskSource } from "@/lib/ask/answer";
import { formatTime } from "@/lib/recording/mock-data";

export type AnswerPart =
  | { kind: "text"; text: string }
  /** [3] is the range [3, 3]. */
  | { kind: "citation"; ranges: [number, number][]; written: string };

export type AnswerBlock =
  | { kind: "paragraph"; parts: AnswerPart[] }
  | { kind: "list"; ordered: boolean; items: AnswerPart[][] };

const DASHES = String.fromCodePoint(0x2013, 0x2014, 0x2212);
// As the API reads them (domain/hearing_assistant.py): [3], [3, 7], [3; 7] or [3-5].
const CITATION = new RegExp(
  `\\[(\\s*\\d{1,4}(?:\\s*[,;\\-${DASHES}]\\s*\\d{1,4})*\\s*)\\]`,
  "g"
);
const CITED = new RegExp(
  `(\\d{1,4})(?:\\s*[\\-${DASHES}]\\s*(\\d{1,4}))?`,
  "g"
);
const CITATION_BEGUN = new RegExp(`\\[[\\d\\s,;\\-${DASHES}]*$`);
const BULLET = new RegExp(`^(?:[-*${String.fromCodePoint(0x2022)}])\\s+`);
const NUMBERED = /^\d{1,2}[.)]\s+/;

export function blocksOf(answer: string, finished = true): AnswerBlock[] {
  const text = (finished ? answer : answer.replace(CITATION_BEGUN, ""))
    .replaceAll("**", "")
    .replaceAll("__", "");
  const blocks: AnswerBlock[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", parts: partsOf(paragraph.join(" ")) });
      paragraph = [];
    }
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = line.match(BULLET);
    const numbered = line.match(NUMBERED);
    const item = bullet ?? numbered;
    if (line === "") {
      endParagraph();
    } else if (item) {
      endParagraph();
      const ordered = numbered !== null && bullet === null;
      const last = blocks.at(-1);
      const parts = partsOf(line.slice(item[0].length));
      if (last?.kind === "list" && last.ordered === ordered) {
        last.items.push(parts);
      } else {
        blocks.push({ kind: "list", ordered, items: [parts] });
      }
    } else {
      paragraph.push(line);
    }
  }
  endParagraph();
  return blocks;
}

function partsOf(text: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let from = 0;
  for (const citation of text.matchAll(CITATION)) {
    const at = citation.index ?? 0;
    if (at > from) parts.push({ kind: "text", text: text.slice(from, at) });
    const ranges = Array.from(
      citation[1].matchAll(CITED),
      ([, first, last]): [number, number] => [
        Number(first),
        Number(last ?? first),
      ]
    );
    parts.push({ kind: "citation", ranges, written: citation[0] });
    from = at + citation[0].length;
  }
  if (from < text.length) parts.push({ kind: "text", text: text.slice(from) });
  return parts;
}

/** As the API counts them: a range written backwards names only its two ends. */
export function sourcesCited(
  ranges: [number, number][],
  sources: readonly AskSource[]
): AskSource[] {
  const found: AskSource[] = [];
  for (const [first, last] of ranges) {
    const named =
      first <= last
        ? sources
            .filter((source) => first <= source.n && source.n <= last)
            .sort((a, b) => a.n - b.n)
        : [first, last].flatMap((n) =>
            sources.filter((source) => source.n === n)
          );
    for (const source of named) {
      if (!found.includes(source)) found.push(source);
    }
  }
  return found;
}

/** For an answer still being written, whose sources aren't known yet. */
export function provisionalNumbers(
  blocks: readonly AnswerBlock[]
): Map<number, number> {
  const order = new Map<number, number>();
  const see = (part: AnswerPart) => {
    if (part.kind !== "citation") return;
    for (const [first, last] of part.ranges) {
      for (const n of first === last ? [first] : [first, last]) {
        if (!order.has(n)) order.set(n, order.size + 1);
      }
    }
  };
  for (const block of blocks) {
    if (block.kind === "paragraph") block.parts.forEach(see);
    else for (const item of block.items) item.forEach(see);
  }
  return order;
}

export function wordsOf(
  blocks: readonly AnswerBlock[],
  sources: readonly AskSource[]
): string {
  const said = (parts: readonly AnswerPart[]) =>
    parts
      .map((part) => {
        if (part.kind === "text") return part.text;
        return sourcesCited(part.ranges, sources).length > 0
          ? ""
          : part.written;
      })
      .join("")
      .replace(/\s+([.,;:!?])/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  return blocks
    .flatMap((block) =>
      block.kind === "paragraph" ? [said(block.parts)] : block.items.map(said)
    )
    .filter((line) => line !== "")
    .map((line) => (/[.!?]$/.test(line) ? line : `${line}.`))
    .join(" ");
}

export function whenSaid(source: AskSource, severalDays: boolean): string {
  const time = formatTime(source.startTime);
  return severalDays && source.day ? `${time} on ${source.day}` : time;
}

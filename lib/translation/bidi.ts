export interface TextRun {
  text: string;
  latin: boolean;
}

const LATIN_RUN = /[A-Za-z0-9À-ɏ](?:[A-Za-z0-9À-ɏ.,'’:/\- ]*[A-Za-z0-9À-ɏ])?/g;

/**
 * Splits right-to-left text into its Latin runs (names, case numbers,
 * English terms) and the rest, so each Latin run can sit in its own `<bdi>`
 * and keep its order inside the Arabic-script line.
 */
export function splitLatinRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let last = 0;
  for (const match of text.matchAll(LATIN_RUN)) {
    const start = match.index ?? 0;
    if (start > last)
      runs.push({ text: text.slice(last, start), latin: false });
    runs.push({ text: match[0], latin: true });
    last = start + match[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last), latin: false });
  return runs;
}

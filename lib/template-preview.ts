import {
  type AvailableTemplate,
  fittingValue,
  ownValue,
  type PreviewBlock,
  sampleValues,
  TemplateRefusedError,
  type TemplateValues,
} from "@/lib/templates-api";

/**
 * Pure parts of the Preview step (DIAAT-563 T-9, templates-20): the sample details as they
 * fit the saved fields, how a failure is worded, saving the file, and how the document's
 * blocks are grouped for the screen.
 */

/** How long the document waits after the last change to the form before it is asked for again. */
export const DOCUMENT_DEBOUNCE_MS = 600;

export interface Failure {
  message: string;
  problems: string[];
  /** The API's status, when it gave one (404: an API from before the document route). */
  status?: number;
}

export function failureOf(err: unknown): Failure {
  if (err instanceof TemplateRefusedError)
    return { message: err.message, problems: err.problems, status: err.status };
  return {
    message: err instanceof Error ? err.message : "Something went wrong",
    problems: [],
  };
}

/** The file name of the downloaded preview (live). */
export const previewFileName = (templateName: string) =>
  `Preview - ${templateName}.docx`;

/** Gives the browser the file to save (live `saveFile`, kept as it is). */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  // In the page, and the URL kept until the download has started: Firefox and Safari
  // drop a download from a detached link or a URL revoked straight away.
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * The sample details once the saved form is known (live `open`): what the administrator had
 * typed, as it fits the saved fields (`fittingValue`), and a new sample for a field with no
 * answer kept or whose kept answer the field can no longer take. A cleared answer (kept as
 * `undefined`) stays cleared.
 */
export function detailsFittingForm(
  form: AvailableTemplate,
  kept: TemplateValues
): TemplateValues {
  const samples = sampleValues(form);
  return Object.fromEntries(
    form.fields.map((f) => {
      const fitted = Object.hasOwn(kept, f.tag)
        ? fittingValue(f, ownValue(kept, f.tag))
        : null;
      return [f.tag, fitted === null ? ownValue(samples, f.tag) : fitted];
    })
  );
}

/** Every field left unanswered, not forgotten: a save does not refill it (live). */
export function clearedDetails(form: AvailableTemplate): TemplateValues {
  return Object.fromEntries(form.fields.map((f) => [f.tag, undefined]));
}

/** What the page shows of the required details that are missing: up to six, then a count. */
export const MISSING_SHOWN = 6;

/** The words of a list label the fill writes into the text of a written list ("•", "(a)"). */
export const WRITTEN_LABEL = /^(•|\([a-z]{1,4}\)) /;

export type BlockGroup =
  | { type: "block"; block: PreviewBlock }
  | { type: "list"; items: PreviewBlock[] }
  | { type: "table"; rows: PreviewBlock[] };

/**
 * The blocks as the screen draws them: consecutive list items are one list, consecutive table
 * rows one table. A dictated block stands alone (it is drawn as a bordered placeholder).
 */
export function groupBlocks(blocks: readonly PreviewBlock[]): BlockGroup[] {
  const groups: BlockGroup[] = [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    if (!block.dictated && block.kind === "list_item") {
      if (last?.type === "list") last.items.push(block);
      else groups.push({ type: "list", items: [block] });
    } else if (!block.dictated && block.kind === "table_row") {
      if (last?.type === "table") last.rows.push(block);
      else groups.push({ type: "table", rows: [block] });
    } else {
      groups.push({ type: "block", block });
    }
  }
  return groups;
}

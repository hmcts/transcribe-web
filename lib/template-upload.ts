import {
  MAX_TEMPLATE_BYTES,
  type TemplateInspection,
} from "@/lib/templates-api";

/**
 * The words and counts of the Upload page (DIAAT-563, templates-15, S-6.10), apart from the
 * page so they can be tested without drawing it.
 */

const MB = 1024 * 1024;

/** "2 MB", from the limit the API holds (never a number written in the copy). */
export const MAX_TEMPLATE_SIZE_TEXT = `${MAX_TEMPLATE_BYTES / MB} MB`;

/** The hint under the drop area's heading. */
export const FORMAT_HINT = `Word documents only (.docx), up to ${MAX_TEMPLATE_SIZE_TEXT}`;

/** The API's own words for a body over the limit (its 413), so a file refused here reads
 * the same as one the API refuses. */
export const FILE_TOO_LARGE = `The file is larger than ${MAX_TEMPLATE_SIZE_TEXT}.`;

export const SEVERAL_FILES = "Choose one Word document at a time.";

export const NOT_REACHED =
  "BenchNotes could not be reached. Check your connection and try again.";

/** What a refusal with no better words says. */
export const SOMETHING_WENT_WRONG =
  "Something went wrong with your file. Try again.";

export const NAME_REQUIRED = "Enter a name for the template";

export const UPLOADED_AS_DRAFT =
  "Uploaded as a draft. Check its fields, then make it available to judges.";

/** The text of a refusal as the API's client gives it: the API's own message, else words for
 * a failure with no answer (a network failure has no status) or none worth showing. */
export function refusalText(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  if (status === undefined) return NOT_REACHED;
  const message = error instanceof Error ? error.message.trim() : "";
  // The client's own text for a reply that had no message in it.
  if (!message || message.startsWith("HTTP error!")) {
    return SOMETHING_WENT_WRONG;
  }
  return message;
}

/** An older API has no `inspect` route: the answer is that there is no such route. */
export function isMissingRoute(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 404 || status === 405;
}

/** The API refuses a name a template already has in plain words (a 400, kept from the live
 * API; not a 409). */
export function isDuplicateName(error: unknown): boolean {
  return (
    error instanceof Error &&
    /^There is already a template called /.test(error.message)
  );
}

/** Whether the answer was not the API's: Front Door's WAF (an HTML page, no message in it)
 * refusing the name in a header. The API's own refusals all carry a message. */
export function looksBlockedByTheWaf(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return (
    status === 403 &&
    error instanceof Error &&
    error.message.startsWith("HTTP error!")
  );
}

/** "42 KB": kilobytes, at least 1. */
export function sizeText(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export interface FoundCounts {
  /** All the boxes. */
  total: number;
  /** Text boxes that are not proposed as a dictated section. */
  text: number;
  dropdown: number;
  date: number;
  /** Boxes that look like a dictated section (proposed as `dictated`). */
  dictated: number;
}

/**
 * What was found, as the page says it. The API counts boxes by kind and a dictated section
 * is a text box, so it is taken out of the text count (the prototype's "5 text, 2 dropdowns,
 * 1 date and 1 that looks like a dictated section" is 9 boxes).
 */
export function foundCounts(inspection: TemplateInspection): FoundCounts {
  const { text, dropdown, date } = inspection.counts;
  const dictated = Math.min(
    text,
    inspection.boxes.filter(
      (box) =>
        box.kind === "text" &&
        inspection.proposals[box.key]?.type === "dictated"
    ).length
  );
  return {
    total: text + dropdown + date,
    text: text - dictated,
    dropdown,
    date,
    dictated,
  };
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

function joined(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** "9 boxes" or "1 box". */
export function boxesText(total: number): string {
  return plural(total, "box", "boxes");
}

/** The kinds found, "5 text, 2 dropdowns, 1 date and 1 that looks like a dictated section";
 * a kind with none is left out. */
export function kindsText(counts: FoundCounts): string {
  const parts: string[] = [];
  if (counts.text > 0) parts.push(`${counts.text} text`);
  if (counts.dropdown > 0) {
    parts.push(plural(counts.dropdown, "dropdown", "dropdowns"));
  }
  if (counts.date > 0) parts.push(plural(counts.date, "date", "dates"));
  if (counts.dictated > 0) {
    parts.push(
      counts.dictated === 1
        ? "1 that looks like a dictated section"
        : `${counts.dictated} that look like dictated sections`
    );
  }
  return joined(parts);
}

/** What a screen reader hears when the file has been checked. */
export function chosenAnnouncement(counts: FoundCounts): string {
  return `File chosen. We found ${boxesText(counts.total)}.`;
}

/**
 * After an upload that leaves problems, the Fields step puts focus on its error summary
 * (templates-16 / templates-31). The page that moves there cannot hand that over through the
 * address, so it leaves a note here, in the page's memory, which the Fields step takes once:
 * nothing is kept across a reload and nothing in it is sensitive.
 */
let focusFieldsSummaryFor: string | null = null;

export function askForFieldsSummaryFocus(templateId: string): void {
  focusFieldsSummaryFor = templateId;
}

/** True once for the template the upload page asked about; the Fields step then focuses its
 * error summary. */
export function takeFieldsSummaryFocus(templateId: string): boolean {
  if (focusFieldsSummaryFor !== templateId) return false;
  focusFieldsSummaryFor = null;
  return true;
}

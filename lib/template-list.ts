/**
 * What the Templates list shows (DIAAT-563, templates-14): the dates, the set-up count and
 * the text of the shared-template dialog, as plain functions so they can be tested alone.
 */

import type { AdminTemplate, SharedTemplate } from "@/lib/templates-api";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const LONDON_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
  timeZone: "Europe/London",
});

/**
 * `2 Dec 2026` (en-GB, the day in London). The month names are fixed here, not left to the
 * browser's locale data, which spells September "Sept" in some versions. A missing or
 * unreadable date is an em dash.
 */
export function updatedText(value: string | null | undefined): string {
  if (!value) return "—";
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "—";
  const parts = Object.fromEntries(
    LONDON_DATE.formatToParts(at).map((part) => [part.type, part.value])
  );
  const month = MONTHS[Number(parts.month) - 1];
  return month ? `${Number(parts.day)} ${month} ${parts.year}` : "—";
}

/** How many things stop the template being complete: the length of `problems` (SD-7). */
export const problemCount = (template: AdminTemplate): number =>
  template.problems.length;

/** The sub line under a template's name: `{file} · v{n}` and where a copy came from. */
export function templateSubLine(template: AdminTemplate): string {
  const parts: string[] = [template.file_name];
  if (typeof template.version_number === "number") {
    parts[0] = `${template.file_name} · v${template.version_number}`;
  }
  if (template.started_from) {
    parts.push(
      `copied from ${template.started_from.name} (${template.started_from.jurisdiction_name})`
    );
  }
  return parts.join(" · ");
}

/**
 * The line under a shared template's name in the dialog: `Shared by {jurisdiction} · {n}
 * fields`. Live offers every shared template, the jurisdiction's own included (P-8), so one
 * of this jurisdiction's own says so.
 */
export function sharedSubLine(shared: SharedTemplate, code: string): string {
  const own = shared.jurisdiction === code ? " (this jurisdiction)" : "";
  const fields = `${shared.field_count} ${shared.field_count === 1 ? "field" : "fields"}`;
  return `Shared by ${shared.jurisdiction_name}${own} · ${fields}`;
}

/** The toast after a copy (the live text). */
export function startedFromSharedToast(
  added: AdminTemplate,
  shared: SharedTemplate,
  code: string
): string {
  return `Started ${added.name} from a copy of ${shared.name} (${shared.jurisdiction_name}): change it as ${code} needs, then make it available to judges.`;
}

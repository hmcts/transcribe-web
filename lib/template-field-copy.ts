import { isAsked, type TemplateFieldType } from "@/lib/templates-api";

/**
 * The words of the Fields step that depend on a field's type (DIAAT-563, templates-16): the
 * one-line description under a box's title (the spec's copy deck, prototype lines 1190 to
 * 1200; each ends with a full stop) and the label of the name input.
 */
export const TYPE_DESCRIPTIONS: Record<TemplateFieldType, string> = {
  text: "A short answer the judge types.",
  long_text: "A longer answer, in a text area.",
  date: "A date, checked as one.",
  // The live API accepts any finite number, so this does not say "whole" (SD-17).
  number: "A number.",
  yes_no: "A yes or no question.",
  dropdown: "One answer, from options typed here or a content list.",
  multi_select:
    "Any number of answers, from options typed here or a content list.",
  written:
    "Paragraphs you write here. Each prints always, or only for a given answer.",
  from_list: "Prints a part of the list items the judge chose in a question.",
  dictated: "The judge dictates it. It becomes a section in Notes.",
  same_as:
    "Prints what another box prints, for a value the Word file has under several tags.",
  // Saved before content lists: the API reads them as the types above.
  legal_issues:
    "Prints a part of the list items the judge chose in a question.",
  benchnotes: "Filled in by BenchNotes.",
};

export function typeDescription(type: TemplateFieldType): string {
  return TYPE_DESCRIPTIONS[type];
}

/** The visible label of the name input: what the name is for depends on the type. */
export function nameLabelOf(type: TemplateFieldType): string {
  if (isAsked(type)) return "Question judges see";
  if (type === "dictated") return "Section name in Notes";
  return "Name (only admins see this)";
}

import {
  type AvailableTemplate,
  missingValues,
  ownValue,
  type TemplateFormField,
  type TemplateValues,
  withPrefills,
} from "@/lib/templates-api";

// DIAAT-559, workspace-16: pure helpers of the Details tab. What is asked, what is still missing,
// how a problem is worded, and the ids that let a link in the error summary or the answers rail
// reach its field. No React here, so the table tests hold every case.

/** The chooser's value for "None. Dictate and copy the text out" (a template id is a UUID). */
export const NO_TEMPLATE_ID = "none";

/** The words of the chooser's "no template" choice (the prototype's, kept). */
export const NO_TEMPLATE_LABEL = "None. Dictate and copy the text out";

/** The hint under the Template chooser: a statement of what the service does (kept from the prototype). */
export const TEMPLATE_HINT =
  "Decides which questions you're asked and what the decision looks like.";

/** The name of the default group, the one a question with no `group` is in (D31, S-4.5). */
export const DEFAULT_GROUP_NAME = "Questions";

/**
 * The headed sections of the form (D31, S-4.5, templates-19, workspace-18): the groups the
 * questions name, in the order of first appearance in `fields` (the administrator's order), each
 * with the places of its questions in `fields`. A question with no group, or a blank one, is in
 * the default group, "Questions". Null when no question names a group: then the form has no
 * section headings at all and is one list, as it was before groups.
 */
export function groupsOfForm(
  fields: readonly TemplateFormField[]
): { name: string; indexes: number[] }[] | null {
  if (!fields.some((f) => f.group?.trim())) return null;
  const groups: { name: string; indexes: number[] }[] = [];
  for (const [index, field] of fields.entries()) {
    const name = field.group?.trim() || DEFAULT_GROUP_NAME;
    const found = groups.find((g) => g.name === name);
    if (found) found.indexes.push(index);
    else groups.push({ name, indexes: [index] });
  }
  return groups;
}

/**
 * The places of the questions in `fields`, in the order the form shows them: group by group
 * when the template names groups (a group's questions are together, in `fields` order), `fields`
 * order otherwise. What the answers rail and the error summary follow, so a link reads top to
 * bottom as the page does.
 */
export function formOrder(fields: readonly TemplateFormField[]): number[] {
  const groups = groupsOfForm(fields);
  return groups ? groups.flatMap((g) => g.indexes) : fields.map((_, i) => i);
}

/** The id of the control (or fieldset) of the template's `index`th question. */
export function detailsFieldId(index: number): string {
  return `details-field-${index}`;
}

/** The id of the question `tag` of `template`, or null if it asks nothing of that tag. */
export function detailsFieldIdOf(
  template: AvailableTemplate,
  tag: string
): string | null {
  const index = template.fields.findIndex((field) => field.tag === tag);
  return index < 0 ? null : detailsFieldId(index);
}

const SELECT_TYPES: ReadonlySet<TemplateFormField["type"]> = new Set([
  "dropdown",
  "yes_no",
  "multi_select",
  "legal_issues",
]);

/**
 * A label read inside a sentence: its first letter in lower case, unless its first word is
 * more than a capital then lower case (an acronym or a name keeps its capitals).
 */
export function inSentence(label: string): string {
  const trimmed = label.trim();
  const first = trimmed.split(/\s+/)[0] ?? "";
  const restOfFirst = first.slice(1);
  return restOfFirst === restOfFirst.toLowerCase()
    ? trimmed.charAt(0).toLowerCase() + trimmed.slice(1)
    : trimmed;
}

/**
 * The sentence for one problem, in the summary and beside the field (the same words in both):
 * "Enter case number", "Select first party is the"; a date typed that is not one keeps its own
 * message ("Enter <label> as DD/MM/YYYY").
 */
export function problemText(
  field: TemplateFormField,
  message: string | undefined
): string {
  if (message === undefined) return "";
  if (message !== `${field.label} is required`) return message;
  return `${SELECT_TYPES.has(field.type) ? "Select" : "Enter"} ${inSentence(field.label)}`;
}

export interface DetailsProblem {
  tag: string;
  /** The id of the question's control or fieldset. */
  id: string;
  label: string;
  /** "Enter case number". */
  text: string;
}

/**
 * The questions with something to put right, in the order the form shows them (group by group,
 * D31), from `errors` (by tag, as `missingValues` words them).
 */
export function detailsProblems(
  template: AvailableTemplate,
  errors: Record<string, string>
): DetailsProblem[] {
  return formOrder(template.fields).flatMap((index) => {
    const field = template.fields[index];
    const message = ownValue(errors, field.tag);
    return message === undefined
      ? []
      : [
          {
            tag: field.tag,
            id: detailsFieldId(index),
            label: field.label,
            text: problemText(field, message),
          },
        ];
  });
}

/**
 * The questions still to answer as the form shows its answers now (the judge's name in a field
 * that starts with it counts as an answer): what the answers rail lists. Missing answers never
 * block dictating (S-4.1).
 */
export function questionsToAnswer(
  template: AvailableTemplate,
  values: TemplateValues,
  judgeName: string,
  caseReference?: string | null
): DetailsProblem[] {
  return detailsProblems(
    template,
    missingValues(
      template,
      withPrefills(template, values, judgeName, caseReference)
    )
  );
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * "12 questions, 3 dictated sections", from what the template says. An API from before DIAAT-416
 * does not list sections: only the questions are counted then.
 */
export function templateSummaryLine(template: AvailableTemplate): string {
  const questions = plural(template.fields.length, "question", "questions");
  if (template.sections === undefined) return questions;
  return `${questions}, ${plural(template.sections.length, "dictated section", "dictated sections")}`;
}

/** The rail's heading: how many questions are left, or that none is. */
export function answersHeading(count: number): string {
  return count === 0
    ? "All questions answered"
    : `${plural(count, "question", "questions")} to answer`;
}

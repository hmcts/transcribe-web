import {
  type AdminTemplate,
  type AnswerRule,
  isAsked,
  LIST_TYPES,
  MAX_OPTION_LENGTH,
  ownValue,
  type StartedFrom,
  type TemplateContentList,
  type TemplateField,
  TITLE_PART,
} from "@/lib/templates-api";

/**
 * The editor's logic, moved out of the templates editor unchanged so the redesigned
 * screens share it (DIAAT-563). What a save sends for each field type (`fieldToSave`),
 * the answers a written paragraph can depend on (`answersOf`) and the select values and
 * limits the field settings use live here.
 */

export const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong";

export function statusOf(template: AdminTemplate): string {
  if (template.problems.length > 0) return "Incomplete";
  return { draft: "Draft", test: "Test group", live: "Live" }[template.stage];
}

export function startedFromText(from: StartedFrom): string {
  const at = new Date(from.copied_at);
  const on = Number.isNaN(at.getTime())
    ? ""
    : ` on ${at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`;
  return `Started from a copy of ${from.name} (${from.jurisdiction_name})${on}. Changes to that template do not change this one.`;
}

export const YES_NO_ANSWERS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export const NEW_RULE: AnswerRule = { field: "", answer: "", text: "" };
// The API's limit on a paragraph's text.
export const RULE_TEXT_LIMIT = 10000;
// Select values for no choice: Radix gives "" no item.
export const TYPED = "typed";
export const ALWAYS = "always";
// A paragraph's question, as its Select value: apart from ALWAYS, whatever the tag.
export const ASKED = "question:";
export const NO_HEADING = "none";

export const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** The options typed that are too long (DIAAT-525), numbered as saved (blank lines left out), and
 * counted as the API counts them: in characters (code points), not UTF-16 units. */
export const tooLongOptions = (text: string) =>
  lines(text).flatMap((option, index) => {
    const length = Array.from(option).length;
    return length > MAX_OPTION_LENGTH ? [{ number: index + 1, length }] : [];
  });

/** What the editors say about one of them. */
export const tooLongOptionText = (option: { number: number; length: number }) =>
  `Option ${option.number} is ${option.length} characters: an option can be up to ${MAX_OPTION_LENGTH}.`;

/** Under the box the options are typed in. */
export const OPTIONS_HINT = `One option per line, in order, each up to ${MAX_OPTION_LENGTH} characters.`;

/** DIAAT-526: the setting that lets the judge answer in their own words. */
export const OFFER_OTHER = "Offer \u201cOther\u201d";
export const OFFER_OTHER_NOTE =
  "The judge types their own answer, printed after the options chosen.";

/** A field as it is saved: only the settings of its type. `fields` are all the fields of the
 * template: a Same as box keeps its group only while it repeats a question (the API's
 * `normalise_fields` does the same). */
export function fieldToSave(
  f: TemplateField,
  optionText: Record<string, string>,
  fields: TemplateField[] = []
): TemplateField {
  const choice = LIST_TYPES.includes(f.type);
  const listed = choice && Boolean(f.content_list);
  const printing = f.type === "from_list" || listed;
  const kept = (value: string | null | undefined) =>
    value?.trim() ? value.trim() : undefined;
  return {
    ...f,
    options: choice && !listed ? lines(ownValue(optionText, f.tag) ?? "") : [],
    source: null,
    // BenchNotes fills it: the judge is never asked.
    required: isAsked(f.type) ? f.required : false,
    prefill: f.type === "text" && f.prefill ? f.prefill : undefined,
    hide_label: isAsked(f.type) && f.hide_label ? true : undefined,
    other: choice && f.other ? true : undefined,
    rules: f.type === "written" ? (f.rules ?? []) : undefined,
    content_list: listed ? f.content_list : undefined,
    question: f.type === "from_list" ? (f.question ?? "") : undefined,
    every_question:
      f.type === "from_list" && f.every_question ? true : undefined,
    part: printing && f.part !== TITLE_PART ? f.part || undefined : undefined,
    print_as:
      f.type === "multi_select" || f.type === "from_list"
        ? f.print_as || undefined
        : undefined,
    heading: printing ? f.heading || undefined : undefined,
    text_before: choice || printing ? kept(f.text_before) : undefined,
    empty_text: choice || printing ? kept(f.empty_text) : undefined,
    same_as: f.type === "same_as" ? (f.same_as ?? "") : undefined,
    // Only a question, or a Same as box repeating one, is on the judge's form: `undefined` for
    // every other box and for the default group, so a template with no groups is saved as before.
    group: onJudgeForm(f, fields) ? groupOf(f) || undefined : undefined,
  };
}

// Order and groups (templates-19) -------------------------------------------------------

/** What the default group (a question with no `group`) is called. */
export const DEFAULT_GROUP = "Questions";

/** The group a field is in, trimmed; "" for the default group. */
export const groupOf = (f: TemplateField): string => (f.group ?? "").trim();

/** The name of a group as shown: the default group is "Questions". */
export const groupTitle = (group: string): string => group || DEFAULT_GROUP;

/**
 * The question a Same as box repeats on the judge's form (API `asked_copy`, SD-23): its source
 * exists, is a question, and is not the box itself. Undefined for any other box.
 */
export function repeatedQuestion(
  f: TemplateField,
  fields: TemplateField[]
): TemplateField | undefined {
  if (f.type !== "same_as" || !f.same_as || f.same_as === f.tag) {
    return undefined;
  }
  const source = fields.find((o) => o.tag === f.same_as);
  return source && isAsked(source.type) ? source : undefined;
}

/** Whether the judge's form has the box: a question, or a Same as box repeating one. */
export const onJudgeForm = (f: TemplateField, fields: TemplateField[]) =>
  isAsked(f.type) || repeatedQuestion(f, fields) !== undefined;

/**
 * The groups of the judge's form, in order, as keys ("" is the default group): the order of
 * first appearance in `fields` (the API's), then groups added here that hold no question yet.
 * The default group is always listed; with no question in it it comes first.
 */
export function groupsOf(
  fields: TemplateField[],
  added: readonly string[] = []
): string[] {
  const groups: string[] = [];
  for (const f of fields) {
    if (!onJudgeForm(f, fields)) continue;
    const group = groupOf(f);
    if (!groups.includes(group)) groups.push(group);
  }
  if (!groups.includes("")) groups.unshift("");
  for (const name of added) {
    const group = name.trim();
    if (group && !groups.includes(group)) groups.push(group);
  }
  return groups;
}

/**
 * The boxes a box moves among: the questions of its group (and Same as boxes repeating one, which
 * are on the judge's form in `fields` order), or the dictated boxes. Empty for a box BenchNotes
 * fills in, which is not movable.
 */
export function peersOf(
  f: TemplateField,
  fields: TemplateField[]
): TemplateField[] {
  if (f.type === "dictated") return fields.filter((o) => o.type === "dictated");
  if (!onJudgeForm(f, fields)) return [];
  const group = groupOf(f);
  return fields.filter((o) => onJudgeForm(o, fields) && groupOf(o) === group);
}

export interface Moved {
  fields: TemplateField[];
  /** The box's place among its peers now, from 1. */
  position: number;
  /** How many peers it has, itself included. */
  count: number;
}

/**
 * Move a box one place up (-1) or down (1) among its peers: it swaps places in `fields` with
 * the neighbouring peer (the boxes between them keep theirs). Null when it cannot move.
 */
export function moveField(
  fields: TemplateField[],
  tag: string,
  delta: -1 | 1
): Moved | null {
  const f = fields.find((o) => o.tag === tag);
  if (!f) return null;
  const peers = peersOf(f, fields);
  const at = peers.indexOf(f);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= peers.length) return null;
  const a = fields.indexOf(f);
  const b = fields.indexOf(peers[to]);
  const next = [...fields];
  [next[a], next[b]] = [next[b], next[a]];
  return { fields: next, position: to + 1, count: peers.length };
}

/**
 * Put a question in a group ("" for the default group), at the end of that group's block in
 * `fields` order: after its last question, or, for a group with none yet, after the last box on
 * the judge's form, so the group comes last (the order is that of first appearance). Null when
 * the box is not on the judge's form or is in the group already.
 */
export function moveToGroup(
  fields: TemplateField[],
  tag: string,
  group: string
): TemplateField[] | null {
  const f = fields.find((o) => o.tag === tag);
  if (!f || !onJudgeForm(f, fields) || groupOf(f) === group) return null;
  const moved: TemplateField = { ...f, group: group || undefined };
  const rest = fields.filter((o) => o !== f);
  let after = -1;
  for (const [index, o] of rest.entries()) {
    if (onJudgeForm(o, fields) && groupOf(o) === group) after = index;
  }
  if (after < 0) {
    for (const [index, o] of rest.entries()) {
      if (onJudgeForm(o, fields)) after = index;
    }
  }
  if (after < 0) after = fields.indexOf(f) - 1;
  return [...rest.slice(0, after + 1), moved, ...rest.slice(after + 1)];
}

/** A question's answers, as written text depends on them: a list's items by id. */
export function answersOf(
  f: TemplateField,
  lists: TemplateContentList[],
  optionText: string
): { value: string; label: string }[] {
  if (f.type === "yes_no") return YES_NO_ANSWERS;
  if (f.content_list) {
    const list = lists.find((l) => l.id === f.content_list);
    return (list?.items ?? []).map((item) => ({
      value: item.id,
      label: item.retired ? `${item.title} (retired)` : item.title,
    }));
  }
  return lines(optionText).map((line) => ({ value: line, label: line }));
}

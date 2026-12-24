/**
 * A jurisdiction's uploaded Word templates (DIAAT-344).
 *
 * In the admin area an administrator who may manage templates uploads one, gets a field for each of
 * its fill-in boxes and links them; judges then choose a template on the
 * recording page and fill its Hearing Details form. Before then (DIAAT-346) the admin
 * previews it: fills that form with sample details and downloads the document a judge
 * would get.
 *
 * The upload goes as the raw request body with Content-Type exactly
 * application/octet-stream and the file's name in X-Upload-Filename, never
 * multipart: Front Door's WAF blocks multipart bodies and lets this path through by
 * a custom Allow rule (see lib/recording/upload-contract.ts).
 */

import { apiClient } from "@/lib/api-client";
import type { SignOff } from "@/lib/sign-off";
import { DATE_FORMAT_HINT, isIsoDate } from "@/lib/typed-date";

export type TemplateFieldType =
  | "text"
  | "long_text"
  | "date"
  | "number"
  | "yes_no"
  | "dropdown"
  | "multi_select"
  | "written"
  | "from_list"
  | "dictated"
  /** Prints what another box prints: a value the Word file has under several tags. */
  | "same_as"
  // Saved before content lists: the API reads them as the types above.
  | "legal_issues"
  | "benchnotes";

/** What a text field's answer starts as on the judge's form (DIAAT-340). */
export type TemplatePrefill = "judge_name";

/** How several things print in one box: on one line, comma-separated; one per line;
 * or as a list, (a), (b), (c). */
export type PrintAs = "comma" | "lines" | "letters";

/** The admin's field types, grouped: those the judge answers, then those BenchNotes
 * fills in. A short text can start with the signed-in judge's name (DIAAT-340). */
export const FIELD_TYPE_GROUPS: {
  label: string;
  types: { value: TemplateFieldType; label: string }[];
}[] = [
  {
    label: "Questions the judge answers",
    types: [
      { value: "text", label: "Short text" },
      { value: "long_text", label: "Long text" },
      { value: "date", label: "Date" },
      { value: "number", label: "Number" },
      { value: "yes_no", label: "Yes / No" },
      { value: "dropdown", label: "Choose one" },
      { value: "multi_select", label: "Choose several" },
    ],
  },
  {
    label: "Filled in by BenchNotes",
    types: [
      { value: "written", label: "Text written here" },
      { value: "from_list", label: "From a list" },
      { value: "dictated", label: "Dictated section" },
      { value: "same_as", label: "Same as another box" },
    ],
  },
];

export const FIELD_TYPES = FIELD_TYPE_GROUPS.flatMap((group) => group.types);

export const PRINT_AS: { value: PrintAs; label: string }[] = [
  { value: "comma", label: "On one line, with commas" },
  { value: "lines", label: "One per line" },
  { value: "letters", label: "As a list: (a), (b), (c)" },
];

/** What a box prints of a list's items when it prints their titles. */
export const TITLE_PART = "title";

/** The questions written text can depend on (DIAAT-411): those with set answers. */
export const ANSWER_TYPES: TemplateFieldType[] = [
  "dropdown",
  "multi_select",
  "yes_no",
];

/** DIAAT-411: a paragraph of written text (Markdown), printed always (no ``field``) or
 * only when the question ``field`` has ``answer``: one of its options (an item's id
 * for a list), or "yes" or "no". */
export interface AnswerRule {
  field: string;
  answer: string;
  text: string;
}

export const LIST_TYPES: TemplateFieldType[] = ["dropdown", "multi_select"];

/** The longest option typed on a Choose one or Choose several question (DIAAT-525):
 * the API refuses a longer one, naming it. */
export const MAX_OPTION_LENGTH = 400;

const NOT_ASKED: TemplateFieldType[] = [
  "written",
  "from_list",
  "dictated",
  "same_as",
  "benchnotes",
];

/** Whether the judge is asked for a field: not those BenchNotes fills. */
export const isAsked = (type: TemplateFieldType): boolean =>
  !NOT_ASKED.includes(type);

/** A box in the uploaded file: every content control with this key. */
export interface TemplateBox {
  key: string;
  label: string;
  kind: "text" | "dropdown" | "date";
  options: string[];
  count: number;
}

/** What fills one box, as the admin set it up. */
export interface TemplateField {
  tag: string;
  label: string;
  type: TemplateFieldType;
  required: boolean;
  options: string[];
  /** Saved before content lists; the API no longer sets it. */
  source?: string | null;
  /** Printed when a box printing a list's items has nothing to print (DIAAT-415). */
  empty_text?: string | null;
  /** Sent only when set, so a field without one is saved as before. */
  prefill?: TemplatePrefill | null;
  /** Text written here: its paragraphs, in the order printed (DIAAT-411). */
  rules?: AnswerRule[] | null;
  /** Choose one or several: the content list whose items are its options. */
  content_list?: string | null;
  /** From a list: the question whose chosen items it prints. */
  question?: string | null;
  /** The part of the items printed (their title when absent). */
  part?: string | null;
  print_as?: PrintAs | null;
  /** A long text part's heading: the title or a short text part, in bold. */
  heading?: string | null;
  /** Printed before the items. */
  text_before?: string | null;
  /** From a list: the items chosen in every question on its question's list, not its
   * own question's only (what a legal framework box from before content lists
   * printed). Sent only when set. */
  every_question?: boolean;
  /** Same as another box: the tag of the box whose content it prints. Sent only for
   * that type, so other fields are saved as before. */
  same_as?: string | null;
  /** DIAAT-438: the judge's form shows the question without its title. Sent only
   * when set, so a field without it is saved as before. */
  hide_label?: boolean;
  /** The headed section of the judge's form the question is in (templates-19, D31/SD-4):
   * absent or empty for the default group, called "Questions". Kept only for a question, or a
   * Same as box repeating one; sent only when set, so a template with no groups is saved as
   * before and its revision (DIAAT-339) does not change. */
  group?: string | null;
  /** DIAAT-526: Choose one or Choose several also offers "Other", for the judge to
   * type their own answer. Sent only when set, so a field without it is saved as
   * before. */
  other?: boolean;
}

export interface AdminTemplate {
  id: string;
  name: string;
  service: string | null;
  file_name: string;
  /** Who can choose it (DIAAT-347): draft, no judge; test, the jurisdiction's test
   * group and administrators; live, all its judges. */
  stage: TemplateStage;
  /** The service lead's sign-off it went live with; null while it is not live. */
  sign_off: SignOff | null;
  boxes: TemplateBox[];
  fields: TemplateField[];
  /** What stops it being saved or moved on; empty when it is complete. */
  problems: string[];
  version: string;
  /** Shared as a base: admins of any jurisdiction can start a template from a copy
   * of it (DIAAT-336). Absent from an API from before then. */
  shared_as_base?: boolean;
  /** The shared template it was copied from, as it was then; null for one uploaded
   * here. */
  started_from?: StartedFrom | null;
  /** When it was last changed, ISO 8601 UTC (DIAAT-563, templates-4); absent from an API
   * from before then. */
  updated_at?: string | null;
  /** What stops it, one item per problem, with the setting that fixes it (templates-4);
   * the same messages as `problems`, plus the content-list problems a save also checks. */
  problem_items?: TemplateProblemItem[];
  /** For each box with no field, the field the API would suggest, by box key. */
  proposals?: Record<string, TemplateField>;
  /** Versioning (templates-9, behind `template_versioning`): the version judges get while
   * a newer one is worked on. Absent or null when none is in progress. */
  live_version?: number | null;
  /** The stage of the version in progress (templates-9). */
  revision_stage?: "draft" | "test" | null;
  /** The number of the latest version (templates-10). */
  version_number?: number;
  /** The stage of the version judges get while another is in progress (templates-9); null
   * when none is in progress. `stage` is that stage too, so this is for completeness. */
  live_stage?: TemplateStage | null;
}

/** One thing that stops a template being saved or moved on (templates-4). */
export interface TemplateProblemItem {
  tag: string | null;
  setting: string;
  message: string;
  /** The paragraph, 1-based, for a problem with a written paragraph. */
  index?: number;
}

export interface StartedFrom {
  template_id: string;
  name: string;
  jurisdiction: string;
  jurisdiction_name: string;
  copied_at: string;
}

/** A part of a content list's items, as a template prints it. */
export interface TemplateListPart {
  id: string;
  name: string;
  tag: string;
  kind: "short_text" | "long_text" | "lines";
}

/** A content list of the jurisdiction, as a template chooses from it: its parts and
 * its items' titles. Its Legal Text Manager keeps it in Document Content. */
export interface TemplateContentList {
  id: string;
  name: string;
  parts: TemplateListPart[];
  items: { id: string; title: string; retired: boolean }[];
}

/** The jurisdiction's content lists; none from an API from before them. */
export async function fetchContentLists(
  code: string
): Promise<TemplateContentList[]> {
  const response = await apiClient.request<TemplateContentList[]>(
    `/admin/jurisdictions/${encodeURIComponent(code)}/content-lists`
  );
  if (response.status === 404) return [];
  if (response.error)
    throw new TemplateRefusedError(
      response.error,
      response.problems,
      response.status
    );
  return response.data ?? [];
}

/** What a part of a list holds: an item's title is a short text. */
export function partKind(
  list: TemplateContentList | undefined,
  part: string | null | undefined
): TemplateListPart["kind"] | undefined {
  if (!part || part === TITLE_PART) return "short_text";
  return list?.parts.find((p) => p.id === part)?.kind;
}

/** A template a jurisdiction shares as a base (DIAAT-336). */
export interface SharedTemplate {
  id: string;
  name: string;
  service: string | null;
  jurisdiction: string;
  jurisdiction_name: string;
  /** How many fields it has. */
  field_count: number;
}

export type TemplateStage = "draft" | "test" | "live";

export const TEMPLATE_STAGES: { value: TemplateStage; label: string }[] = [
  { value: "draft", label: "Draft: no judge can choose it" },
  {
    value: "test",
    label: "Test: its test group and administrators can choose it",
  },
  { value: "live", label: "Live: all its judges can choose it" },
];

export interface TemplateSave {
  name: string;
  service: string | null;
  fields: TemplateField[];
  stage: TemplateStage;
  /** Needed when it goes live (DIAAT-347). */
  sign_off?: { service_lead: string; confirmed: true } | null;
  /** Share it as a base, or stop (DIAAT-336); left out, as it is. */
  shared_as_base?: boolean;
  /** Move the version in progress (templates-10, behind `template_versioning`): Draft, Test
   * or Live (Live needs `sign_off`). Left out, the version stays where it is. */
  revision_stage?: TemplateStage;
  version: string;
}

/** A refusal with the API's list of what is missing (each box or field named). */
export class TemplateRefusedError extends Error {
  readonly problems: string[];
  readonly status?: number;
  /** The refusal's machine-readable code (`detail.code`), when it has one. */
  readonly code?: string;

  constructor(
    message: string,
    problems: string[] = [],
    status?: number,
    code?: string
  ) {
    super(message);
    this.name = "TemplateRefusedError";
    this.problems = problems;
    this.status = status;
    this.code = code;
  }
}

/** The API's refusals to delete a template that is not in Draft, or has a version in progress. */
export const TEMPLATE_NOT_DRAFT = "template_not_draft";
export const VERSION_IN_PROGRESS = "version_in_progress";

async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const response = await apiClient.request<T>(endpoint, options);
  if (response.error)
    throw new TemplateRefusedError(
      response.error,
      response.problems,
      response.status,
      response.code
    );
  return response.data as T;
}

const base = (code: string) =>
  `/admin/jurisdictions/${encodeURIComponent(code)}/templates`;

export function fetchTemplates(code: string): Promise<AdminTemplate[]> {
  return request(base(code));
}

export const UPLOAD_CONTENT_TYPE = "application/octet-stream";

/** The largest Word file the API takes (its `MAX_TEMPLATE_BYTES`): 2 MB. A file over it is
 * refused before it is sent, in the API's own words ("The file is larger than 2 MB."). */
export const MAX_TEMPLATE_BYTES = 2 * 1024 * 1024;

/** What a new template is called and for which service (DIAAT-563, S-6.10), sent with the
 * file as the API reads them: only when a template is created, never with a new file. */
export interface TemplateNaming {
  name: string;
  service?: string | null;
}

/** Upload a template, or (``replace``) a new file for one. ``named`` gives a new template its
 * name and service, URL-encoded in headers like the file's name (the body is the raw file, so
 * they cannot travel with it; the WAF reads JSON bodies). */
export function uploadTemplate(
  code: string,
  file: File,
  replace?: { id: string; version: string },
  named?: TemplateNaming
): Promise<AdminTemplate> {
  const query = replace
    ? `?${new URLSearchParams({ replace: replace.id, version: replace.version })}`
    : "";
  const naming: Record<string, string> = {};
  if (!replace && named) {
    if (named.name) naming["X-Template-Name"] = encodeURIComponent(named.name);
    if (named.service) {
      naming["X-Template-Service"] = encodeURIComponent(named.service);
    }
  }
  return request(`${base(code)}${query}`, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": UPLOAD_CONTENT_TYPE,
      "X-Upload-Filename": encodeURIComponent(file.name),
      ...naming,
    },
  });
}

/** One content control of a Word file. */
export interface InspectedBox {
  key: string;
  label: string;
  kind: "text" | "dropdown" | "date";
  /** How many times it appears in the file. */
  count: number;
}

/** What is in a Word file, before any template is made from it (DIAAT-563, S-6.10). */
export interface TemplateInspection {
  file_name: string;
  size: number;
  /** A name no template of the jurisdiction has. */
  name_suggestion: string;
  boxes: InspectedBox[];
  /** How many boxes of each kind. A box proposed as a dictated section is a text box. */
  counts: { text: number; dropdown: number; date: number };
  /** The field each box would start with, by box key. */
  proposals: Record<
    string,
    { type?: TemplateFieldType } & Record<string, unknown>
  >;
}

/** Ask what is in a Word file without creating anything. The same raw body and headers as
 * an upload, and refused in the same words. An older API has no such route (404 or 405). */
export function inspectTemplateFile(
  code: string,
  file: File
): Promise<TemplateInspection> {
  return request(`${base(code)}/inspect`, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": UPLOAD_CONTENT_TYPE,
      "X-Upload-Filename": encodeURIComponent(file.name),
    },
  });
}

/** Save a template. Its JSON goes as application/octet-stream, as uploads do: Front
 * Door's WAF reads a JSON body and blocks the admin's text when it looks like code
 * ("select the reason from", "--", <u>, {{Tag}}). */
export function saveTemplate(
  code: string,
  id: string,
  body: TemplateSave
): Promise<AdminTemplate> {
  return request(`${base(code)}/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(body),
    headers: { "Content-Type": UPLOAD_CONTENT_TYPE },
  });
}

/** The templates any jurisdiction shares as a base, to start one from (DIAAT-336). */
export function fetchSharedTemplates(code: string): Promise<SharedTemplate[]> {
  return request(
    `/admin/jurisdictions/${encodeURIComponent(code)}/base-templates`
  );
}

/** A new draft template of the jurisdiction from a copy of a shared one: its
 * own from then on, which later changes to the shared one do not change. */
export function startFromSharedTemplate(
  code: string,
  templateId: string
): Promise<AdminTemplate> {
  return request(`${base(code)}/from-base`, {
    method: "POST",
    body: JSON.stringify({ template_id: templateId }),
  });
}

/**
 * Discard the version in progress (templates-32, behind `template_versioning`): the live
 * version's content comes back as the working copy and judges are untouched. Names the
 * `version` it was made from, so a change made meanwhile is refused (409), never undone.
 */
export function discardRevision(
  code: string,
  id: string,
  version: string
): Promise<AdminTemplate> {
  return request(`${base(code)}/${encodeURIComponent(id)}/revision/discard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version }),
  });
}

export function deleteTemplate(code: string, id: string): Promise<void> {
  return request(`${base(code)}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// The judge's side --------------------------------------------------------------------

export interface TemplateOption {
  value: string;
  label: string;
}

/** One field of the Hearing Details form built from a template. */
export interface TemplateFormField {
  tag: string;
  label: string;
  type: Exclude<
    TemplateFieldType,
    "written" | "from_list" | "dictated" | "same_as" | "benchnotes"
  >;
  required: boolean;
  options: TemplateOption[];
  /** DIAAT-340: the form starts with the signed-in judge's name; they can change it. */
  prefill?: TemplatePrefill | null;
  /** DIAAT-438: shown without its title (screen readers still read it). Absent from
   * an API from before it. */
  hide_label?: boolean;
  /** A Same as another box box repeating a question: that question's tag. It starts
   * with the answer given there, and follows it until the judge changes it; left
   * empty, the document prints that question's answer. Absent from an API from
   * before it. */
  same_as?: string | null;
  /** The headed section of the form the question is in; null or absent for the default
   * group (templates-7). */
  group?: string | null;
  /** DIAAT-526: also offers "Other": the judge's own text is the answer itself (Choose
   * one's text, or one more entry in Choose several's). Absent from an API from
   * before it. */
  other?: boolean;
}

/** A dictation section (DIAAT-416): a box the judge's dictation goes in. */
export interface TemplateSection {
  tag: string;
  label: string;
}

export interface AvailableTemplate {
  id: string;
  name: string;
  service: string | null;
  fields: TemplateFormField[];
  /** Its dictation sections, in order: with several, the judge chooses which they
   * are dictating. Absent from an API from before DIAAT-416. */
  sections?: TemplateSection[];
  /** This version of it (DIAAT-339): a draft keeps it, and its submission names it,
   * so the document is made from the version the draft started with. Absent from
   * an API from before then. */
  revision?: string;
  /** Which stage it is at, when the API says: "test" for a template only its test group and
   * administrators can choose (DIAAT-347). Absent until the API sends it (a backend dependency of
   * New hearing, hearings-14): a screen shows the "Test" label only when it is "test". */
  stage?: "live" | "test";
}

export type TemplateValue = string | boolean | string[];
export type TemplateValues = Record<string, TemplateValue | undefined>;

/** The templates the tab's jurisdiction's judges can choose. */
export function fetchAvailableTemplates(): Promise<AvailableTemplate[]> {
  return request("/jurisdictions/templates");
}

/** A template as a draft started with it (DIAAT-339), once it has changed or been
 * switched off: refused (TemplateRefusedError, 404) when the judge could never
 * choose that version. */
export function fetchTemplateRevision(
  id: string,
  revision: string
): Promise<AvailableTemplate> {
  return request(
    `/jurisdictions/templates/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revision)}`
  );
}

/**
 * A value by box tag, its own only. Tags are whatever the template's author typed in
 * Word, so one can be "__proto__" or "constructor": a plain lookup would find
 * Object.prototype's instead. Maps of tags are built with Object.fromEntries or
 * computed keys, which always make own properties.
 */
export function ownValue<T>(
  record: Readonly<Record<string, T>>,
  key: string
): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isEmpty(value: TemplateValue | undefined): boolean {
  return (
    value === undefined ||
    (typeof value === "string" && !value.trim()) ||
    (Array.isArray(value) && value.length === 0)
  );
}

/** Whether the judge has answered anything: answers are not kept in the draft. */
export function hasAnswers(values: TemplateValues): boolean {
  return Object.values(values).some((value) => !isEmpty(value));
}

/** What a typed date that is not one is told (DIAAT-340). */
export function dateFormatMessage(label: string): string {
  return `Enter ${label} as ${DATE_FORMAT_HINT}`;
}

/** Each required field left empty, and each date typed that is not one, by tag: the
 * message to show beside it. */
export function missingValues(
  template: AvailableTemplate,
  values: TemplateValues
): Record<string, string> {
  return Object.fromEntries(
    template.fields.flatMap((field) => {
      const value = ownValue(values, field.tag);
      if (isEmpty(value))
        return field.required
          ? [[field.tag, `${field.label} is required`]]
          : [];
      if (
        field.type === "date" &&
        !(typeof value === "string" && isIsoDate(value))
      )
        return [[field.tag, dateFormatMessage(field.label)]];
      return [];
    })
  );
}

/**
 * DIAAT-340: the answers with the signed-in judge's name in each field that starts
 * with it, until the judge changes it. Changed, even to nothing, it is theirs.
 * Likewise each copy of a question (``same_as``) shows that question's answer, as
 * typed or as it starts, until the judge changes the copy.
 */
export function withPrefills(
  template: AvailableTemplate,
  values: TemplateValues,
  judgeName: string,
  /**
   * The hearing's stored case reference (D41, workspace-26): shown in the template's first
   * short-text question until the judge answers it. Not an answer of theirs until they do.
   */
  caseReference?: string | null
): TemplateValues {
  // The first short-text question, unless it starts with the judge's name: that is not a case reference.
  const firstText = template.fields.find((field) => field.type === "text");
  const caseField =
    caseReference && firstText && !firstText.prefill ? firstText : undefined;
  const prefilled = (
    judgeName
      ? template.fields.filter(
          (field) =>
            field.prefill === "judge_name" && !Object.hasOwn(values, field.tag)
        )
      : []
  ).map((field) => [field.tag, judgeName] as const);
  if (caseField && caseReference && !Object.hasOwn(values, caseField.tag)) {
    prefilled.push([caseField.tag, caseReference]);
  }
  const named: TemplateValues =
    prefilled.length === 0
      ? values
      : { ...values, ...Object.fromEntries(prefilled) };
  const following = template.fields.flatMap((field) => {
    if (!field.same_as || Object.hasOwn(values, field.tag)) return [];
    const source = ownValue(named, field.same_as);
    return source === undefined ? [] : [[field.tag, source] as const];
  });
  return following.length === 0
    ? named
    : { ...named, ...Object.fromEntries(following) };
}

/** The values to send: the template's fields only, empty ones left out. */
export function valuesToSend(
  template: AvailableTemplate,
  values: TemplateValues
): Record<string, TemplateValue> {
  return Object.fromEntries(
    template.fields.flatMap((field) => {
      const value = ownValue(values, field.tag);
      return isEmpty(value) ? [] : [[field.tag, value as TemplateValue]];
    })
  );
}

// The admin's preview (DIAAT-346) ------------------------------------------------------

const templatePath = (code: string, id: string) =>
  `${base(code)}/${encodeURIComponent(id)}`;

function localDate(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** Sample details to start the preview from: something in every field, which the
 * admin can change. */
export function sampleValues(
  template: AvailableTemplate,
  today: Date = new Date()
): TemplateValues {
  return Object.fromEntries(
    template.fields.map((field): [string, TemplateValue | undefined] => {
      const first = field.options[0]?.value;
      switch (field.type) {
        case "date":
          return [field.tag, localDate(today)];
        case "number":
          return [field.tag, "1"];
        case "yes_no":
          return [field.tag, true];
        case "dropdown":
          return [field.tag, first];
        case "multi_select":
        case "legal_issues":
          return [field.tag, first === undefined ? [] : [first]];
        case "long_text":
          return [field.tag, `Sample ${field.label}\nA second paragraph.`];
        default:
          return [field.tag, `Sample ${field.label}`];
      }
    })
  );
}

/** A real calendar date written YYYY-MM-DD, as the date picker and the API take it:
 * not 2026-02-31. */
function isCalendarDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * A sample answer kept from before a save, as it fits the field now (the admin may
 * have changed its type or options since): only the choices still offered, and null
 * when the field's control could not show it or the API would refuse it, so a new
 * sample is used instead. An unanswered field (undefined) stays unanswered.
 */
export function fittingValue(
  field: TemplateFormField,
  value: TemplateValue | undefined
): TemplateValue | undefined | null {
  if (value === undefined) return undefined;
  const offered = new Set(field.options.map((option) => option.value));
  switch (field.type) {
    case "yes_no":
      return typeof value === "boolean" ? value : null;
    case "multi_select":
    case "legal_issues": {
      if (!Array.isArray(value)) return null;
      // DIAAT-526: one answer of the judge's own, while it still offers "Other".
      const own = field.other
        ? value.filter((choice) => !offered.has(choice)).slice(0, 1)
        : [];
      const kept = [...value.filter((choice) => offered.has(choice)), ...own];
      return kept.length === 0 && value.length > 0 ? null : kept;
    }
    case "dropdown":
      return typeof value === "string" &&
        (!value || offered.has(value) || field.other)
        ? value
        : null;
    case "date": {
      if (typeof value !== "string") return null;
      const text = value.trim();
      return !text || isCalendarDate(text) ? text : null;
    }
    case "number": {
      if (typeof value !== "string") return null;
      const text = value.trim();
      return !text || Number.isFinite(Number(text)) ? text : null;
    }
    default:
      return typeof value === "string" ? value : null;
  }
}

/**
 * A failure of the preview, in plain words (TemplateRefusedError, with ``problems``
 * when the API lists them), also when it is not the API's own: a network error, or a
 * page from the firewall.
 */
function previewFailure(response: {
  error?: string;
  problems?: string[];
  status?: number;
}): TemplateRefusedError {
  // Not the API's own words: a page it did not write ("HTTP error!"), or a 405, which
  // the client words for developers before reading any body.
  const own =
    response.status !== undefined &&
    response.status !== 405 &&
    !/^HTTP error!/.test(response.error ?? "");
  return new TemplateRefusedError(
    own
      ? (response.error ?? "")
      : response.status === undefined
        ? "BenchNotes could not be reached to make the preview. Check your connection and try again."
        : `BenchNotes could not make the preview (error ${response.status}). Try again, and if it keeps failing, contact the BenchNotes team.`,
    response.problems,
    response.status
  );
}

/** The template's Hearing Details form as its judges will get it, whether or not
 * they can choose it yet. */
export async function fetchTemplateForm(
  code: string,
  id: string
): Promise<AvailableTemplate> {
  const response = await apiClient.request<AvailableTemplate>(
    `${templatePath(code, id)}/form`
  );
  if (response.error) throw previewFailure(response);
  return response.data as AvailableTemplate;
}

/** The template filled with ``values`` as a judge's submission fills it: the .docx a
 * judge would get, with sample text where the dictation goes. */
export async function previewTemplate(
  code: string,
  id: string,
  body: { values: Record<string, TemplateValue>; version: string }
): Promise<Blob> {
  const response = await apiClient.request<Blob>(
    `${templatePath(code, id)}/preview`,
    { method: "POST", body: JSON.stringify(body) },
    { as: "blob" }
  );
  if (response.error) throw previewFailure(response);
  return response.data as Blob;
}

// The preview's document on screen (DIAAT-563, D10, templates-8) -----------------------

/** A stretch of a block's text with its formatting (only sent where some is formatted). */
export interface PreviewRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/** One block of the filled document, in document order. */
export interface PreviewBlock {
  kind: "heading" | "paragraph" | "list_item" | "table_row";
  /** A heading's level (from 1) or a list item's (from 0). */
  level?: number;
  text: string;
  runs?: PreviewRun[];
  /** A table row: the text of each cell (`text` has them side by side). */
  cells?: string[];
  /** The sample text where the judge's dictation goes, and whose section it is. */
  dictated?: boolean;
  tag?: string;
}

export interface PreviewBlocks {
  blocks: PreviewBlock[];
  /** The tags of the dictation sections shown, in order. */
  dictated_tags: string[];
  /** The document was longer than the screen version carries and was cut at a block. */
  truncated?: boolean;
}

/**
 * The template filled with ``values`` as the download fills it, read back as blocks for the
 * screen. The same body and refusals as ``previewTemplate`` (so it is sent the same way); the
 * .docx stays the document a judge would get, this is an approximation of it (D10). A 404
 * (``status``) is an API from before the route.
 */
export async function previewBlocks(
  code: string,
  id: string,
  body: { values: Record<string, TemplateValue>; version: string }
): Promise<PreviewBlocks> {
  const response = await apiClient.request<PreviewBlocks>(
    `${templatePath(code, id)}/preview-blocks`,
    { method: "POST", body: JSON.stringify(body) }
  );
  if (response.error) throw previewFailure(response);
  return response.data as PreviewBlocks;
}

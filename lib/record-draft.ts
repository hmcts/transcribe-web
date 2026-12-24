import {
  IAC_SECTIONS,
  type SectionedTranscript,
  SINGLE_SECTION,
  sectionEntries,
  transcriptSize,
} from "@/components/audio/dictation/types";
import { normalizeOptionalEditorText } from "@/lib/editor-contracts";
import {
  type AvailableTemplate,
  fittingValue,
  hasAnswers,
  ownValue,
  type TemplateValue,
  type TemplateValues,
} from "@/lib/templates-api";
import { parseTypedDate } from "@/lib/typed-date";

/**
 * What the record page saves in its draft besides the transcript (DIAAT-414):
 * the notes and a template's answers, so none of the judge's work is lost when
 * they leave the page or switch jurisdiction. The API keeps `form_data` as it is
 * given. A draft saved by the retired IAC hearing form also holds that form's
 * hearing details (`appellantName`, `legalIssues` and so on): they are read past,
 * since no form takes them now, while its transcript and notes are restored.
 */
export interface DraftFormData {
  notes?: string;
  template?: DraftTemplate;
  /**
   * Answers for questions the template in use does not ask (DIAAT-559, SD-15): kept, by box tag,
   * when the judge changed template, and given back when a template asks them again. A sibling
   * of `template`, not inside it, because the API reads `template.values` as the answers to
   * submit.
   */
  keptAnswers?: TemplateValues;
  [retired: string]: unknown;
}

/** The template a draft was started with: which, the judge's answers, and (DIAAT-339)
 * the version of it, which the draft keeps when the template changes. */
export interface DraftTemplate {
  id: string;
  values: TemplateValues;
  revision?: string;
}

export interface RecordDraftWork {
  transcript: SectionedTranscript;
  /** The notes editor's content, and what it holds untouched. */
  notes: string;
  defaultNotes: string;
  templateId: string | null;
  templateValues: TemplateValues;
  /** The version of the template (DIAAT-339), when the API gives one. */
  templateRevision?: string;
  /** Answers kept from other templates (SD-15): none is ever left out of a saved draft. */
  keptAnswers?: TemplateValues;
}

export function hasTranscript(transcript: SectionedTranscript): boolean {
  return transcriptSize(transcript) > 0;
}

export function hasNotes(notes: string, defaultNotes: string): boolean {
  return (
    normalizeOptionalEditorText(notes) !==
    normalizeOptionalEditorText(defaultNotes)
  );
}

/** Whether the page holds anything of the judge's that a draft should keep. */
export function hasWork(work: RecordDraftWork): boolean {
  return (
    hasTranscript(work.transcript) ||
    hasNotes(work.notes, work.defaultNotes) ||
    (work.templateId !== null && hasAnswers(work.templateValues)) ||
    // Answers kept from another template are the judge's work: a page holding only them must
    // not delete the draft.
    hasAnswers(work.keptAnswers ?? {})
  );
}

/** The draft's form data: the notes and template answers, only when there are
 * any. The template is kept with its answers, with dictation (DIAAT-416: which
 * sections it was dictated in are its) and with notes (DIAAT-339: the draft keeps
 * the version it was started with). */
export function draftFormData(work: RecordDraftWork): DraftFormData {
  const keptAnswers = hasAnswers(work.keptAnswers ?? {})
    ? work.keptAnswers
    : undefined;
  return {
    ...(hasNotes(work.notes, work.defaultNotes) && { notes: work.notes }),
    ...(keptAnswers && { keptAnswers }),
    ...(work.templateId !== null &&
      (hasAnswers(work.templateValues) ||
        keptAnswers !== undefined ||
        hasTranscript(work.transcript) ||
        hasNotes(work.notes, work.defaultNotes)) && {
        template: {
          id: work.templateId,
          values: work.templateValues,
          ...(work.templateRevision && { revision: work.templateRevision }),
        },
      }),
  };
}

/** The kept answers as saved: only a map of tag to an answer of a kind a form holds; anything
 * else in it is read past. None when there are none to give back. */
function readKeptAnswers(saved: unknown): TemplateValues | undefined {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
    return undefined;
  }
  const entries = Object.entries(saved).filter(
    (entry): entry is [string, TemplateValue] => {
      const value = entry[1];
      return (
        typeof value === "string" ||
        typeof value === "boolean" ||
        (Array.isArray(value) && value.every((v) => typeof v === "string"))
      );
    }
  );
  const kept: TemplateValues = Object.fromEntries(entries);
  return hasAnswers(kept) ? kept : undefined;
}

/** A saved draft's form data, split back into the notes and the template answers;
 * anything else in it (the retired IAC hearing form's details) is left out. */
export function fromDraftFormData(saved: DraftFormData | null | undefined): {
  notes: string | null;
  template: DraftTemplate | null;
  /** Present only when the draft holds answers kept from other templates. */
  keptAnswers?: TemplateValues;
} {
  const { notes, template } = saved ?? {};
  const keptAnswers = readKeptAnswers(saved?.keptAnswers);
  return {
    ...(keptAnswers && { keptAnswers }),
    notes: typeof notes === "string" ? notes : null,
    template:
      template &&
      typeof template === "object" &&
      typeof template.id === "string" &&
      template.values &&
      typeof template.values === "object"
        ? {
            id: template.id,
            values: template.values,
            ...(typeof template.revision === "string" && {
              revision: template.revision,
            }),
          }
        : null,
  };
}

/** A transcript dictated without a template, as the page's one section now holds it.
 * A draft of the retired IAC hearing form kept Background, Evidence and Facts apart:
 * they are joined in that order, as the judge dictated and the form printed them. */
export function inOneSection(
  transcript: SectionedTranscript
): SectionedTranscript {
  const [only] = SINGLE_SECTION;
  const iacKeys = new Set<string>(IAC_SECTIONS.map((section) => section.key));
  const others = Object.entries(transcript).flatMap(([key, entries]) =>
    iacKeys.has(key) ? [] : (entries ?? [])
  );
  return {
    [only.key]: [
      ...IAC_SECTIONS.flatMap((section) =>
        sectionEntries(transcript, section.key)
      ),
      ...others,
    ],
  };
}

/** Whether a saved draft holds anything the page can restore: a transcript, notes
 * or a template's answers. One that holds only the retired IAC hearing form's
 * details has nothing the page can show, so it is not offered for restore. */
export function hasRestorableWork(
  transcript: SectionedTranscript | null | undefined,
  saved: DraftFormData | null | undefined
): boolean {
  const { notes, template } = fromDraftFormData(saved);
  return hasTranscript(transcript ?? {}) || notes !== null || template !== null;
}

/** Restored answers as they fit their template now (its fields and options may
 * have changed since the save): any its form could not show, or the API would
 * refuse, are left out rather than submitted unseen. A date is kept as the day it
 * names, else as typed (DIAAT-340): the form shows it, and says its format before a
 * submit. */
export function fitToTemplate(
  template: AvailableTemplate,
  values: TemplateValues
): TemplateValues {
  return Object.fromEntries(
    template.fields.flatMap((field) => {
      const value = ownValue(values, field.tag);
      const fitted =
        field.type === "date" && typeof value === "string"
          ? (parseTypedDate(value) ?? value)
          : fittingValue(field, value);
      return fitted === undefined || fitted === null
        ? []
        : [[field.tag, fitted]];
    })
  );
}

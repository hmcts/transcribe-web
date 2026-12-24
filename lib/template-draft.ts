import type {
  AdminTemplate,
  TemplateField,
  TemplateStage,
} from "@/lib/templates-api";

/**
 * The editor's working copy of a template (DIAAT-563): what the live `TemplateFieldsEditor`
 * keeps in its own state, held by the template provider so it survives a visit to the
 * Preview or Publish step. It starts from the API's saved copy; it is never sent as it is
 * (`fieldToSave` decides what is).
 */
export interface TemplateDraft {
  name: string;
  /** "" for none. */
  service: string;
  stage: TemplateStage;
  shared: boolean;
  fields: TemplateField[];
  /** Each list's options as typed, one per line, by tag. */
  optionText: Record<string, string>;
  /**
   * Groups of questions added here that no question is in yet (templates-19). A group exists
   * only as the `group` of the fields (SD-4), so these are kept only until Save: an empty group is
   * not stored. Counts as an unsaved edit while there are any.
   */
  groups: string[];
}

/** The working copy of a saved template: the same starting point as the live editor's. */
export function draftOf(template: AdminTemplate): TemplateDraft {
  return {
    name: template.name,
    service: template.service ?? "",
    stage: template.stage,
    shared: template.shared_as_base ?? false,
    fields: template.fields,
    optionText: Object.fromEntries(
      template.fields.map((f) => [f.tag, f.options.join("\n")])
    ),
    groups: [],
  };
}

/** A comparable form of a working copy: two copies are the same when these are equal. */
export function draftForm(draft: TemplateDraft): string {
  return JSON.stringify({
    name: draft.name,
    service: draft.service,
    stage: draft.stage,
    shared: draft.shared,
    fields: draft.fields,
    optionText: draft.optionText,
    groups: draft.groups,
  });
}

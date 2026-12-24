"use client";

import { RefreshCcwIcon } from "lucide-react";
import { TemplateFieldInput } from "@/components/audio/dictation/template-field-input";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type AvailableTemplate,
  hasAnswers,
  ownValue,
  type TemplateFormField,
  type TemplateValue,
  type TemplateValues,
  withPrefills,
} from "@/lib/templates-api";
import { cn } from "@/lib/utils";
import {
  CASE_REFERENCE_NOTE,
  caseReferenceField,
} from "@/lib/workspace/case-reference";
import {
  detailsFieldId,
  groupsOfForm,
  NO_TEMPLATE_ID,
  NO_TEMPLATE_LABEL,
  TEMPLATE_HINT,
  templateSummaryLine,
} from "@/lib/workspace/details";

/**
 * The Hearing Details form of an uploaded template (DIAAT-344): the judge chooses one
 * of the jurisdiction's templates, and fills the fields its admin set up, in their
 * order. BenchNotes fills the rest (written text, wording from the jurisdiction's
 * content lists, the judgment). A Choose one or Choose several question on a content
 * list offers its items by title. Either can offer "Other" (DIAAT-526): the judge
 * types their own answer, which is the answer itself (Choose one's text, or one more
 * entry in Choose several's).
 *
 * `variant="workspace"` is the hearing workspace's Details tab (DIAAT-559, SD-14, SD-23): an
 * optional question says "(optional)" and a required one has no asterisk, an error is the
 * kit's (a message with an icon and a hidden "Error: ", the same words as the error summary),
 * each question has a stable id for the summary's links, and a judge with several templates may
 * also choose none. The default is `/record`'s form, unchanged.
 */

// Kept here for the callers that import it from the form (the template editor's tests).
export { groupsOfForm };

/** The types whose question takes a whole row of the workspace's two-column grid (prototype 2057). */
const WIDE_TYPES: ReadonlySet<TemplateFormField["type"]> = new Set([
  "multi_select",
  "legal_issues",
  "long_text",
]);

/**
 * Two columns from 761 px, one at 760 px and below (prototype 412, 2092: `form-grid`). `min-w-0`
 * on the cells lets a select or a long word shrink instead of widening the page (AC-X10).
 */
const QUESTION_GRID =
  "grid grid-cols-1 gap-x-5 gap-y-4 min-[761px]:grid-cols-2 [&>*]:min-w-0";

export function templateLabel(template: AvailableTemplate): string {
  return template.service
    ? `${template.name} (${template.service})`
    : template.name;
}

export function TemplateForm({
  templates,
  templateId,
  onTemplateChange,
  values,
  onValuesChange,
  errors,
  onClear,
  headingLevel = 2,
  fieldId,
  judgeName = "",
  yourDetailsHref,
  variant = "legacy",
  keptAnswerCount = 0,
  caseReference = null,
}: {
  templates: AvailableTemplate[];
  templateId: string;
  onTemplateChange: (id: string) => void;
  values: TemplateValues;
  onValuesChange: (values: TemplateValues) => void;
  errors: Record<string, string>;
  /** Discard every answer (a dropdown or yes/no cannot be unanswered otherwise). */
  onClear: () => void;
  /** Its heading's level: 5 inside the live admin preview (DIAAT-346), 3 in the redesigned Preview step. */
  headingLevel?: 2 | 3 | 5;
  /**
   * An id for each question's control (or fieldset), by its place in the form, so a page can link to
   * it (the Preview step's error summary). Not the workspace's own ids, and it changes nothing else.
   */
  fieldId?: (index: number) => string;
  /** The signed-in judge's name, for the fields that start with it (DIAAT-340). */
  judgeName?: string;
  /** Where the judge changes the name those fields start with (not in the admin's preview). */
  yourDetailsHref?: string;
  /** "workspace": the Details tab of the hearing workspace (see above). */
  variant?: "legacy" | "workspace";
  /**
   * Workspace only: how many answers are kept from other templates (SD-15). Clear answers is the
   * one way they are deleted, so it asks first, naming what goes.
   */
  keptAnswerCount?: number;
  /**
   * Workspace only, on a hearing that has a stored case reference (D41, workspace-26): the answer
   * to the template's case number question starts as it and says so under the question.
   */
  caseReference?: string | null;
}) {
  const isWorkspace = variant === "workspace";
  // The workspace's chooser may say "none": no questions, the dictation kept as text.
  const noTemplate = isWorkspace && templateId === NO_TEMPLATE_ID;
  const template = templates.find((t) => t.id === templateId) ?? templates[0];
  const Heading = headingLevel === 5 ? "h5" : headingLevel === 3 ? "h3" : "h2";
  const set = (tag: string, value: TemplateValue | undefined) =>
    onValuesChange({ ...values, [tag]: value });
  // The judge's own answers, and the name in each field that starts with it until
  // they change it: it is not an answer of theirs until then.
  const shownValues = withPrefills(template, values, judgeName, caseReference);
  const caseTag = caseReference ? caseReferenceField(template)?.tag : undefined;

  const chooser = isWorkspace ? (
    <div className="space-y-2">
      <Label htmlFor="template-choice">Template</Label>
      <p id="template-choice-hint" className="text-xs text-muted-foreground">
        {TEMPLATE_HINT}
      </p>
      {templates.length === 1 ? (
        <p id="template-choice" className="text-sm">
          {templateLabel(template)}
        </p>
      ) : (
        <Select
          value={noTemplate ? NO_TEMPLATE_ID : template.id}
          onValueChange={onTemplateChange}
        >
          <SelectTrigger
            id="template-choice"
            aria-describedby="template-choice-hint"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {templates.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {templateLabel(t)}
              </SelectItem>
            ))}
            <SelectItem value={NO_TEMPLATE_ID}>{NO_TEMPLATE_LABEL}</SelectItem>
          </SelectContent>
        </Select>
      )}
      {!noTemplate && (
        <p className="text-sm text-muted-foreground">
          {templateSummaryLine(template)}
        </p>
      )}
    </div>
  ) : (
    <div className="space-y-2">
      <Label htmlFor="template-choice">Template</Label>
      {templates.length === 1 ? (
        <p id="template-choice" className="text-sm">
          {templateLabel(template)}
        </p>
      ) : (
        <Select value={template.id} onValueChange={onTemplateChange}>
          <SelectTrigger id="template-choice">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {templates.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {templateLabel(t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );

  // The questions, under a heading per group when the template names any (templates-19).
  const renderQuestions = () => {
    const inputs = template.fields.map((field, index) => {
      const input = (
        <TemplateFieldInput
          key={`${template.id}:${field.tag}`}
          field={field}
          value={ownValue(shownValues, field.tag)}
          error={ownValue(errors, field.tag)}
          onChange={(value) => set(field.tag, value)}
          nameHref={
            field.prefill === "judge_name" ? yourDetailsHref : undefined
          }
          workspaceId={isWorkspace ? detailsFieldId(index) : undefined}
          controlId={fieldId?.(index)}
          note={field.tag === caseTag ? CASE_REFERENCE_NOTE : undefined}
        />
      );
      // The workspace lays questions out two to a row (prototype form-grid); a choose-several
      // list and a long text take the whole row.
      return isWorkspace ? (
        <div
          key={`${template.id}:${field.tag}`}
          className={cn(WIDE_TYPES.has(field.type) && "col-span-full")}
        >
          {input}
        </div>
      ) : (
        input
      );
    });
    const grid = (children: React.ReactNode) =>
      isWorkspace ? (
        <div className={QUESTION_GRID} data-slot="details-grid">
          {children}
        </div>
      ) : (
        children
      );
    const groups = groupsOfForm(template.fields);
    // No group, or only the default one: the form as it always was, with no extra heading.
    if (!groups) return grid(inputs);
    const GroupHeading = `h${Number(Heading.slice(1)) + 1}` as
      | "h3"
      | "h4"
      | "h6";
    return groups.map((group) => (
      <fieldset
        key={group.name}
        className={cn(
          "mx-0 min-w-0 border-0 p-0",
          isWorkspace ? "space-y-4" : "space-y-6"
        )}
      >
        <legend className="mb-3 p-0">
          <GroupHeading className="text-base font-semibold">
            {group.name}
          </GroupHeading>
        </legend>
        {grid(group.indexes.map((index) => inputs[index]))}
      </fieldset>
    ));
  };

  return (
    <form className="space-y-6" noValidate onSubmit={(e) => e.preventDefault()}>
      <div
        className={cn(
          "flex items-center justify-between gap-2",
          // At 320 px the heading and Clear answers wrap rather than push the page wider.
          isWorkspace && "flex-wrap"
        )}
      >
        <Heading
          id={isWorkspace ? "details-form-heading" : undefined}
          className="text-lg font-semibold"
        >
          Hearing details
        </Heading>
        {!noTemplate &&
          (hasAnswers(values) || (isWorkspace && keptAnswerCount > 0)) &&
          (isWorkspace ? (
            <ConfirmDialog
              destructive
              title={`Clear your answers to \u201C${template.name}\u201D?`}
              description={
                keptAnswerCount > 0
                  ? `This clears the answers on this page and the ${keptAnswerCount === 1 ? "1 answer" : `${keptAnswerCount} answers`} kept from other templates. It cannot be undone.`
                  : "This clears the answers on this page. It cannot be undone."
              }
              confirmLabel="Clear answers"
              onConfirm={onClear}
              trigger={
                <Button type="button" variant="ghost" size="sm">
                  <RefreshCcwIcon className="mr-1 h-4 w-4" aria-hidden />
                  Clear answers
                </Button>
              }
            />
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={onClear}>
              <RefreshCcwIcon className="mr-1 h-4 w-4" aria-hidden />
              Clear answers
            </Button>
          ))}
      </div>
      {chooser}

      {noTemplate ? (
        <p className="text-sm text-muted-foreground">
          Without a template there are no questions. Your dictation is kept as
          text for you to copy. Your answers are kept: choose the template again
          to see them.
        </p>
      ) : (
        renderQuestions()
      )}
    </form>
  );
}

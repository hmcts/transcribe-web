"use client";

import Link from "next/link";
import type { Question } from "@/components/admin/templates/field-configuration";
import { FilledSettings } from "@/components/admin/templates/filled-settings";
import { QuestionSettings } from "@/components/admin/templates/question-settings";
import { FIELD_CONTROL } from "@/components/ui/field-control";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { groupOf, groupTitle, onJudgeForm } from "@/lib/template-editing";
import { nameLabelOf, typeDescription } from "@/lib/template-field-copy";
import { templateHref } from "@/lib/template-routes";
import {
  FIELD_TYPE_GROUPS,
  FIELD_TYPES,
  isAsked,
  type TemplateContentList,
  type TemplateField,
  type TemplateFieldType,
} from "@/lib/templates-api";
import { cn } from "@/lib/utils";

/**
 * The right pane of the Fields step for the selected box that has a field (DIAAT-563 T-4, S-6.7,
 * templates-16): the box's tag, its label, what its type is, the two controls every box has
 * (the type and its name), the type's settings, and where the box is used in the Word file.
 *
 * The ids of the controls are fixed because the problems summary (templates-31) moves focus to
 * them: `te-type` and `te-label` here; the settings add their own (`te-options`, `te-list`,
 * `te-question`, `te-sameAs`, `te-rule{n}`, units 17 and 18).
 *
 * The pane is keyed by the box's tag by its parent, so the settings (which keep a cursor
 * position, for instance) start afresh when another box is chosen, while a change of type
 * redraws the pane without remounting the type control, which keeps focus.
 */
export const TYPE_CONTROL_ID = "te-type";
export const LABEL_CONTROL_ID = "te-label";
export const PANE_TITLE_ID = "te-title";
export const GROUP_CONTROL_ID = "te-group";

export interface FieldPaneProps {
  templateId: string;
  field: TemplateField;
  /** Every field of the working copy (the settings of some types read the others). */
  fields: TemplateField[];
  /** How many places the box has in the Word file (`boxes[].count`). */
  places: number;
  lists: TemplateContentList[];
  listsReady: boolean;
  /** This field's options as typed, one per line. */
  options: string;
  onOptions: (text: string) => void;
  onChange: (change: Partial<TemplateField>) => void;
  onType: (type: TemplateFieldType) => void;
  /** The groups of the judge's form, as keys ("" is the default group, "Questions"). */
  groups?: string[];
  /** Put the question in a group (templates-19); it moves to the end of that group. */
  onGroup?: (group: string) => void;
  /** The questions written text can depend on (DIAAT-411), with their answers. */
  questions: Question[];
  /** The questions the judge answers, whose answers written text can print. */
  answerable: { tag: string; label: string }[];
  paneRef?: React.Ref<HTMLElement>;
}

export function FieldPane({
  templateId,
  field,
  fields,
  places,
  lists,
  listsReady,
  options,
  onOptions,
  onChange,
  onType,
  groups = [],
  onGroup,
  questions,
  answerable,
  paneRef,
}: FieldPaneProps) {
  const known = FIELD_TYPES.some((t) => t.value === field.type);
  return (
    <section
      ref={paneRef}
      aria-labelledby={PANE_TITLE_ID}
      data-slot="field-pane"
      className="min-w-0 px-4 py-5 min-[1100px]:px-[26px] min-[1100px]:py-[22px]"
    >
      <p className="mb-0.5 text-xs font-semibold text-muted-foreground">
        BOX IN THE WORD FILE ·{" "}
        <span className="font-mono text-[11.5px]">{`{{${field.tag}}}`}</span>
      </p>
      <h2 id={PANE_TITLE_ID} className="break-words text-xl font-semibold">
        {field.label || field.tag}
      </h2>
      <p className="mb-[18px] mt-1 text-sm text-muted-foreground">
        {typeDescription(field.type)}
      </p>

      <div className="grid gap-4 min-[600px]:grid-cols-2">
        <div
          className={cn(
            "flex min-w-0 flex-col gap-1.5",
            !isAsked(field.type) && "min-[600px]:col-span-2"
          )}
        >
          <Label htmlFor={TYPE_CONTROL_ID}>Field type</Label>
          <select
            id={TYPE_CONTROL_ID}
            className={cn(FIELD_CONTROL, "w-full")}
            value={field.type}
            onChange={(e) => onType(e.target.value as TemplateFieldType)}
          >
            {FIELD_TYPE_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.types.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </optgroup>
            ))}
            {/* A type saved before content lists, which the API reads as another. */}
            {known ? null : <option value={field.type}>{field.type}</option>}
          </select>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5 min-[600px]:col-span-2">
          <Label htmlFor={LABEL_CONTROL_ID}>{nameLabelOf(field.type)}</Label>
          <Input
            id={LABEL_CONTROL_ID}
            value={field.label}
            maxLength={200}
            onChange={(e) => onChange({ label: e.target.value })}
          />
        </div>

        <FieldSettings
          field={field}
          fields={fields}
          lists={lists}
          listsReady={listsReady}
          options={options}
          onOptions={onOptions}
          onChange={onChange}
          groups={groups}
          onGroup={onGroup}
          questions={questions}
          answerable={answerable}
        />
      </div>

      <p className="mt-[18px] text-xs text-muted-foreground">
        Box <span className="font-mono text-[11.5px]">{field.tag}</span> appears
        in {places} place{places === 1 ? "" : "s"} in the Word file
        {places > 1 ? ". Every place gets the same answer" : ""}.{" "}
        <Link
          href={templateHref(templateId, "preview")}
          className="underline underline-offset-2"
        >
          Preview it
        </Link>
      </p>
    </section>
  );
}

/** "Group on the judge's form" (templates-19, S-6.7): the question's group, from the groups there are. */
function GroupSelect({
  group,
  groups,
  onGroup,
  className,
}: {
  group: string;
  groups: string[];
  onGroup: (group: string) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 min-[600px]:max-w-xs",
        className
      )}
    >
      <Label htmlFor={GROUP_CONTROL_ID}>Group on the judge’s form</Label>
      <select
        id={GROUP_CONTROL_ID}
        className={cn(FIELD_CONTROL, "w-full")}
        value={group}
        onChange={(e) => onGroup(e.target.value)}
      >
        {(groups.includes(group) ? groups : [...groups, group]).map((g) => (
          <option key={g} value={g}>
            {groupTitle(g)}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * The settings of the box's type, which change with the type and show only the ones that
 * apply (S-6.7). A question the judge answers has `QuestionSettings` (templates-17: the two
 * checkboxes every question has, then the settings of its type). The four types BenchNotes
 * fills in are arranged by `FilledSettings` (templates-18); what is saved is what the live
 * editor saves.
 */
function FieldSettings({
  field,
  fields,
  lists,
  listsReady,
  options,
  onOptions,
  onChange,
  groups = [],
  onGroup,
  questions,
  answerable,
}: Pick<
  FieldPaneProps,
  | "field"
  | "fields"
  | "lists"
  | "listsReady"
  | "options"
  | "onOptions"
  | "onChange"
  | "groups"
  | "onGroup"
  | "questions"
  | "answerable"
>) {
  // A question, or a Same as box repeating one (its copy is on the judge's form, SD-23).
  const group =
    onGroup && onJudgeForm(field, fields) ? (
      <GroupSelect
        group={groupOf(field)}
        groups={groups}
        onGroup={onGroup}
        className="min-[600px]:col-span-2"
      />
    ) : null;
  if (isAsked(field.type))
    return (
      <>
        {group}
        <QuestionSettings
          field={field}
          lists={lists}
          listsReady={listsReady}
          options={options}
          onOptions={onOptions}
          onChange={onChange}
        />
      </>
    );
  return (
    <div
      data-slot="field-settings"
      className="flex min-w-0 flex-col gap-4 min-[600px]:col-span-2"
    >
      {group}
      <FilledSettings
        field={field}
        fields={fields}
        lists={lists}
        listsReady={listsReady}
        onChange={onChange}
        questions={questions}
        answerable={answerable}
      />
    </div>
  );
}

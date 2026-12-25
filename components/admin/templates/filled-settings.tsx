"use client";

import { Mic } from "lucide-react";
import type { Question } from "@/components/admin/templates/field-configuration";
import { ParagraphSettings } from "@/components/admin/templates/paragraph-settings";
import { PrintSettings } from "@/components/admin/templates/print-settings";
import {
  CheckOption,
  SettingSelect,
} from "@/components/admin/templates/setting-controls";
import { Notice } from "@/components/ui/notice";
import {
  LIST_TYPES,
  type TemplateContentList,
  type TemplateField,
} from "@/lib/templates-api";

/** The ids of the controls the problems summary moves focus to (templates-31). */
export const QUESTION_CONTROL_ID = "te-question";
export const SAME_AS_CONTROL_ID = "te-sameAs";

export interface FilledSettingsProps {
  field: TemplateField;
  /** Every field of the working copy: the settings of some types read the others. */
  fields: TemplateField[];
  lists: TemplateContentList[];
  listsReady: boolean;
  onChange: (change: Partial<TemplateField>) => void;
  /** The questions written text can depend on, with their answers. */
  questions: Question[];
  /** The questions the judge answers, whose answers written text can print. */
  answerable: { tag: string; label: string }[];
}

/**
 * The settings of the four types BenchNotes fills in (DIAAT-563 T-7, S-6.7, templates-18;
 * prototype lines 3449 to 3473): Text written here, From a list, Same as another box and
 * Dictated section. Field type and the box's name come before them in the pane; what is saved
 * is what the live editor saves (the live `FieldConfiguration` is still the engine of the old
 * editor).
 */
export function FilledSettings({
  field,
  fields,
  lists,
  listsReady,
  onChange,
  questions,
  answerable,
}: FilledSettingsProps) {
  switch (field.type) {
    case "written":
      return (
        <ParagraphSettings
          rules={field.rules ?? []}
          questions={questions}
          answerable={answerable}
          listsReady={listsReady}
          onRules={(rules) => onChange({ rules })}
        />
      );
    case "from_list":
      return (
        <FromListSettings
          field={field}
          fields={fields}
          lists={lists}
          listsReady={listsReady}
          onChange={onChange}
        />
      );
    case "same_as":
      return (
        <SameAsSettings field={field} fields={fields} onChange={onChange} />
      );
    case "dictated":
      return <DictatedNotice label={field.label} />;
    default:
      // A type from before content lists has nothing here to set.
      return null;
  }
}

/** From a list: the question whose chosen items it prints, then how they print. */
function FromListSettings({
  field,
  fields,
  lists,
  listsReady,
  onChange,
}: Pick<
  FilledSettingsProps,
  "field" | "fields" | "lists" | "listsReady" | "onChange"
>) {
  // The questions that choose from a content list: not this box.
  const onLists = fields.filter(
    (o) => LIST_TYPES.includes(o.type) && o.content_list && o.tag !== field.tag
  );
  const question = onLists.find((o) => o.tag === field.question);
  const list = lists.find((l) => l.id === question?.content_list);
  const sameList = onLists.filter(
    (o) => question && o.content_list === question.content_list
  );
  return (
    <>
      <SettingSelect
        id={QUESTION_CONTROL_ID}
        label="Prints the items chosen in"
        hint={
          onLists.length > 0
            ? "Only questions on a content list are offered."
            : "No question in this template chooses from a content list yet. Set one up first."
        }
        value={field.question ?? ""}
        // Another question has other items: what was printed of the first goes.
        onChange={(v) => onChange({ question: v, part: null, heading: null })}
      >
        <option value="" disabled>
          Choose a question
        </option>
        {onLists.map((o) => (
          <option key={o.tag} value={o.tag}>
            {o.label || o.tag} (
            {lists.find((l) => l.id === o.content_list)?.name ??
              (listsReady ? "a list this jurisdiction no longer has" : "list")}
            )
          </option>
        ))}
        {field.question && !question ? (
          <option value={field.question}>
            A question that no longer chooses from a content list
          </option>
        ) : null}
      </SettingSelect>
      {question && (sameList.length > 1 || field.every_question) ? (
        // A box saved before the choice of a question prints every question's items.
        <CheckOption
          label="Also print the items chosen in the other questions on this list"
          checked={!!field.every_question}
          onChange={(every) => onChange({ every_question: every })}
        />
      ) : null}
      {question ? (
        <PrintSettings
          field={field}
          list={list}
          listsReady={listsReady}
          several={question.type === "multi_select"}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}

/** Same as another box: it prints what the box it names prints. */
function SameAsSettings({
  field,
  fields,
  onChange,
}: Pick<FilledSettingsProps, "field" | "fields" | "onChange">) {
  // Any other box that prints something of its own: not itself, not another copy.
  const sources = fields.filter(
    (o) => o.tag !== field.tag && o.type !== "same_as"
  );
  const named = field.same_as ?? "";
  // The box it was set to copy has since become a copy itself, or is gone: say so here
  // (saving would be refused), rather than show an empty choice.
  const gone =
    named && !sources.some((o) => o.tag === named)
      ? fields.find((o) => o.tag === named)
      : undefined;
  let problem: string | null = null;
  if (named && !sources.some((o) => o.tag === named)) {
    if (!gone)
      problem = `“${named}” is not a box of this template any more: choose another.`;
    else if (gone.tag === field.tag)
      problem = "It cannot print the same as itself: choose another box.";
    else
      problem = `“${gone.label || gone.tag}” now prints the same as another box: choose the box it copies, or another.`;
  }
  return (
    <>
      <SettingSelect
        id={SAME_AS_CONTROL_ID}
        label="Prints the same as"
        error={problem ? <span role="alert">{problem}</span> : undefined}
        value={named}
        onChange={(same_as) => onChange({ same_as })}
      >
        <option value="" disabled>
          Choose a box
        </option>
        {sources.map((o) => (
          <option key={o.tag} value={o.tag}>
            {o.label || o.tag} ({o.tag})
          </option>
        ))}
        {problem ? (
          <option value={named}>
            {gone ? `${gone.label || gone.tag} (${gone.tag})` : named}
          </option>
        ) : null}
      </SettingSelect>
      {/* D39: the owner still confirms this sentence. */}
      <Notice>
        It prints whatever that box prints. If that box is a question the judge
        answers, the judge's form shows a copy of it that starts with their
        answer; they can change it, and if they leave it empty it prints what
        the original prints.
      </Notice>
    </>
  );
}

/** Dictated section: a section of Notes, named by the box's name. */
function DictatedNotice({ label }: { label: string }) {
  const name = label.trim();
  return (
    <Notice icon={<Mic />}>
      {name
        ? `Judges dictate this as the “${name}” section in Notes. Sections appear in the order of this list.`
        : "Judges dictate this as a section in Notes once you name it above. Sections appear in the order of this list."}
    </Notice>
  );
}

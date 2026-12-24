"use client";

import Link from "next/link";
import { useId } from "react";
import {
  PrintAsField,
  PrintSettings,
} from "@/components/admin/templates/print-settings";
import {
  CheckOption,
  LIST_CONTROL_ID,
  OPTIONS_CONTROL_ID,
  SettingSelect,
} from "@/components/admin/templates/setting-controls";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/announce";
import {
  OFFER_OTHER,
  OFFER_OTHER_NOTE,
  OPTIONS_HINT,
  tooLongOptions,
  tooLongOptionText,
} from "@/lib/template-editing";
import { contentListsHref } from "@/lib/template-routes";
import type { TemplateContentList, TemplateField } from "@/lib/templates-api";
import { useAccess } from "@/providers/access";

export interface QuestionSettingsProps {
  field: TemplateField;
  lists: TemplateContentList[];
  listsReady: boolean;
  /** This field's options as typed, one per line. */
  options: string;
  onOptions: (text: string) => void;
  onChange: (change: Partial<TemplateField>) => void;
}

/**
 * The settings of a question the judge answers (DIAAT-563 T-6, S-6.7, templates-17; prototype
 * lines 3426 to 3448): the two checkboxes every question has, then the settings of its type.
 * "Field type" and "Question judges see" come before them in the pane, and "Group on the
 * judge's form" (templates-19) goes between.
 *
 * The prototype's Hint, "Judges can add more than one" and "Only ask when" are not shown: the
 * first is not in the model (SD-5), the others are not built yet (SD-15).
 *
 * Short text, Long text, Date, Number and Yes / No have nothing more to set than the
 * one-line description under the box's title; Short text can start with the judge's name.
 * Choose one and Choose several take their options typed here or from a content list.
 */
export function QuestionSettings({
  field,
  lists,
  listsReady,
  options,
  onOptions,
  onChange,
}: QuestionSettingsProps) {
  return (
    <div
      data-slot="field-settings"
      className="flex min-w-0 flex-col gap-4 min-[600px]:col-span-2"
    >
      <div className="flex flex-col gap-2">
        <CheckOption
          label="Judges must answer this"
          checked={field.required}
          onChange={(required) => onChange({ required })}
        />
        <CheckOption
          label="Hide title on Hearing Details"
          inlineHint="(screen readers still hear it)"
          checked={field.hide_label === true}
          onChange={(hidden) => onChange({ hide_label: hidden || undefined })}
        />
      </div>
      {field.type === "text" ? (
        // DIAAT-340: as the IAC's form does for its first judge.
        <CheckOption
          label="Start with the signed-in judge’s name (they can change it)"
          note="The name a judge saves in Your details, or else the name worked out from their email address."
          checked={field.prefill === "judge_name"}
          onChange={(on) => onChange({ prefill: on ? "judge_name" : null })}
        />
      ) : null}
      {field.type === "dropdown" || field.type === "multi_select" ? (
        <ChoiceSettings
          field={field}
          lists={lists}
          listsReady={listsReady}
          options={options}
          onOptions={onOptions}
          onChange={onChange}
        />
      ) : null}
    </div>
  );
}

/** Options typed here, or the items of a content list, and how the chosen ones print. */
function ChoiceSettings({
  field,
  lists,
  listsReady,
  options,
  onOptions,
  onChange,
}: QuestionSettingsProps) {
  const { can } = useAccess();
  const sourceName = useId();
  const tooLong = tooLongOptions(options);
  const several = field.type === "multi_select";
  const onList = Boolean(field.content_list);
  const list = lists.find((l) => l.id === field.content_list);
  // Not before the lists have loaded: nothing to choose then, and a field's list is not
  // called missing yet. A field already on a list keeps its radio.
  const noLists = listsReady && lists.length === 0;
  const listDisabled = !onList && (!listsReady || noLists);

  const chooseSource = (on: boolean) => {
    if (on) {
      const first = lists[0];
      if (!first) return;
      onChange({
        content_list: first.id,
        part: null,
        heading: null,
        print_as: null,
        text_before: null,
        empty_text: null,
      });
      announce("Options now come from a content list");
    } else {
      // What it printed of the list's items goes with them (the live editor's rule).
      onChange({
        content_list: null,
        part: null,
        heading: null,
        print_as: null,
        text_before: null,
        empty_text: null,
      });
      announce("Options are now typed here");
    }
  };

  const items = list?.items.filter((i) => !i.retired).length;
  const listHint = (
    <>
      {list
        ? `Judges choose by title from its ${items} item${items === 1 ? "" : "s"}, in its order. `
        : "Judges choose by title from the list’s items, in its order. "}
      {can("legal_text.manage") ? (
        <>
          Content lists are managed under Manage &gt;{" "}
          <Link
            href={contentListsHref(field.content_list ?? undefined)}
            className="underline underline-offset-2"
          >
            Content lists
          </Link>
          .
        </>
      ) : (
        "Content lists are managed under Manage > Content lists."
      )}
    </>
  );

  return (
    <>
      <Field group label="Options" id="te-options-source">
        <div className="flex flex-col gap-1">
          <label className="flex min-h-6 items-center gap-2 text-sm">
            <input
              type="radio"
              name={sourceName}
              value="typed"
              checked={!onList}
              onChange={() => chooseSource(false)}
              className="size-[18px] shrink-0 accent-[color:var(--bn-accent,hsl(var(--primary)))]"
            />
            Typed here
          </label>
          <label
            className={`flex min-h-6 items-center gap-2 text-sm ${listDisabled ? "opacity-70" : ""}`}
          >
            <input
              type="radio"
              name={sourceName}
              value="list"
              checked={onList}
              disabled={listDisabled}
              onChange={() => chooseSource(true)}
              className="size-[18px] shrink-0 accent-[color:var(--bn-accent,hsl(var(--primary)))]"
            />
            <span>
              The items of a content list
              {listsReady && noLists && !onList ? (
                <span className="text-xs text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
                  {" "}
                  (this jurisdiction has none yet)
                </span>
              ) : null}
            </span>
          </label>
        </div>
      </Field>
      {onList ? (
        <>
          <SettingSelect
            id={LIST_CONTROL_ID}
            label="Content list"
            hint={listHint}
            value={field.content_list ?? ""}
            onChange={(id) =>
              onChange({
                content_list: id,
                // What it printed of the other list's items goes with them.
                part: null,
                heading: null,
                print_as: null,
                text_before: null,
                empty_text: null,
              })
            }
          >
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            {list ? null : (
              <option value={field.content_list ?? ""}>
                {listsReady
                  ? "A list this jurisdiction no longer has"
                  : "A content list (not loaded yet)"}
              </option>
            )}
          </SettingSelect>
          <PrintSettings
            field={field}
            list={list}
            listsReady={listsReady}
            several={several}
            onChange={onChange}
          />
        </>
      ) : (
        <>
          <Field
            id={OPTIONS_CONTROL_ID}
            label="Options"
            hint={OPTIONS_HINT}
            error={
              tooLong.length > 0
                ? tooLong.map((option) => (
                    <span key={option.number} className="block">
                      {tooLongOptionText(option)}
                    </span>
                  ))
                : undefined
            }
          >
            {(control) => (
              <Textarea
                {...control}
                rows={Math.min(8, Math.max(3, options.split("\n").length))}
                value={options}
                onChange={(e) => onOptions(e.target.value)}
              />
            )}
          </Field>
          {several ? <PrintAsField field={field} onChange={onChange} /> : null}
        </>
      )}
      <CheckOption
        label={OFFER_OTHER}
        note={OFFER_OTHER_NOTE}
        checked={field.other === true}
        onChange={(other) => onChange({ other: other || undefined })}
      />
    </>
  );
}

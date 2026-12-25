"use client";

import { SettingSelect } from "@/components/admin/templates/setting-controls";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NO_HEADING } from "@/lib/template-editing";
import {
  PRINT_AS,
  type PrintAs,
  partKind,
  type TemplateContentList,
  type TemplateField,
  TITLE_PART,
} from "@/lib/templates-api";

const KIND_LABEL = {
  short_text: "short text",
  long_text: "long text",
  lines: "lines",
};

export const PRINT_AS_CONTROL_ID = "te-printAs";

/** "When several are chosen": how the items chosen print (the live `PrintAsSelect`). */
export function PrintAsField({
  field,
  onChange,
  className,
}: {
  field: TemplateField;
  onChange: (change: Partial<TemplateField>) => void;
  className?: string;
}) {
  return (
    <SettingSelect
      id={PRINT_AS_CONTROL_ID}
      label="When several are chosen"
      className={className}
      value={field.print_as ?? "comma"}
      onChange={(v) =>
        onChange({ print_as: v === "comma" ? null : (v as PrintAs) })
      }
    >
      {PRINT_AS.map((p) => (
        <option key={p.value} value={p.value}>
          {p.label}
        </option>
      ))}
    </SettingSelect>
  );
}

/**
 * How a box prints a list's items (DIAAT-563 T-6, prototype `printSettings`, line 3434): which
 * part, laid out how, with what before it, and what when nothing is chosen. Used for a question
 * on a content list and (templates-18) for a From a list box, with `several` saying whether the
 * question the items are chosen in is Choose several.
 *
 * The saved settings are the live editor's: a long text part has a Heading (the item's title or
 * one of the list's short text parts, in bold); any other part has the layout for several
 * ("lines" parts print as a list by default), which a Choose one does not have.
 */
export function PrintSettings({
  field,
  list,
  listsReady,
  several,
  onChange,
}: {
  field: TemplateField;
  list: TemplateContentList | undefined;
  listsReady: boolean;
  several: boolean;
  onChange: (change: Partial<TemplateField>) => void;
}) {
  const kind = partKind(list, field.part);
  const part = field.part || TITLE_PART;
  const parts = list?.parts ?? [];
  const headings = parts.filter((p) => p.kind === "short_text");
  const headingKnown =
    !field.heading ||
    field.heading === TITLE_PART ||
    headings.some((p) => p.id === field.heading);
  return (
    <fieldset
      data-slot="print-settings"
      className="m-0 flex min-w-0 flex-col gap-4 rounded-[var(--bn-r-md,0.5rem)] border p-4"
    >
      <legend className="px-1 text-sm font-semibold">Print settings</legend>
      <SettingSelect
        id="te-part"
        label="What prints"
        hint={
          list
            ? `Each part of “${list.name}” has its own Word tag too.`
            : undefined
        }
        value={part}
        onChange={(v) => onChange({ part: v, heading: null })}
      >
        <option value={TITLE_PART}>The items’ titles</option>
        {parts.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({KIND_LABEL[p.kind]})
          </option>
        ))}
        {part !== TITLE_PART && !kind ? (
          <option value={part}>
            {listsReady
              ? "A part the list no longer has"
              : "A part of the list (not loaded yet)"}
          </option>
        ) : null}
      </SettingSelect>
      {kind === "long_text" ? (
        <SettingSelect
          id="te-heading"
          label="Heading"
          value={field.heading || NO_HEADING}
          onChange={(v) => onChange({ heading: v === NO_HEADING ? null : v })}
        >
          <option value={NO_HEADING}>No heading</option>
          <option value={TITLE_PART}>Each item’s title, in bold</option>
          {headings.map((p) => (
            <option key={p.id} value={p.id}>
              Each item’s {p.name}, in bold
            </option>
          ))}
          {headingKnown ? null : (
            <option value={field.heading ?? ""}>
              A heading the list no longer has
            </option>
          )}
        </SettingSelect>
      ) : several ? (
        <PrintAsField field={field} onChange={onChange} />
      ) : null}
      <Field id="te-textBefore" label="Text before it" optional>
        {(control) => (
          <Input
            {...control}
            maxLength={2000}
            value={field.text_before ?? ""}
            onChange={(e) => onChange({ text_before: e.target.value || null })}
          />
        )}
      </Field>
      <Field
        id="te-emptyText"
        label="Text when nothing is chosen"
        optional
        hint="Left blank, the line is removed when nothing is chosen."
      >
        {(control) => (
          <Input
            {...control}
            maxLength={2000}
            value={field.empty_text ?? ""}
            onChange={(e) => onChange({ empty_text: e.target.value || null })}
          />
        )}
      </Field>
    </fieldset>
  );
}

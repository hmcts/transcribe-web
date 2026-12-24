"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { FIELD_CONTROL } from "@/components/ui/field-control";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * The small controls the settings of a box share (DIAAT-563 T-6, templates-17): a labelled
 * native select and a labelled checkbox. Each visible label is a real `<label>`, so the
 * accessible name starts with the visible text (AC-X6).
 *
 * The ids of the controls the problems summary moves focus to are fixed (templates-31):
 * `te-options` and `te-list` are built here; `te-question`, `te-sameAs` and `te-rule{n}` by
 * the settings of the types BenchNotes fills in (templates-18).
 */
export const OPTIONS_CONTROL_ID = "te-options";
export const LIST_CONTROL_ID = "te-list";

export function SettingSelect({
  id,
  label,
  hint,
  error,
  optional,
  value,
  onChange,
  className,
  children,
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Field
      id={id}
      label={label}
      hint={hint}
      error={error}
      optional={optional}
      className={className}
    >
      {(control) => (
        <select
          {...control}
          className={cn(FIELD_CONTROL, "w-full")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {children}
        </select>
      )}
    </Field>
  );
}

/**
 * A checkbox with its label beside it. `inlineHint` is part of the label (the prototype's
 * "(screen readers still hear it)"); `note` is a sentence under it that describes it.
 */
export function CheckOption({
  label,
  inlineHint,
  note,
  checked,
  onChange,
}: {
  label: string;
  inlineHint?: string;
  note?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex min-h-6 items-start gap-2">
        <Checkbox
          id={id}
          className="size-6"
          checked={checked}
          aria-describedby={note ? noteId : undefined}
          onCheckedChange={(value) => onChange(value === true)}
        />
        <Label htmlFor={id} className="text-sm font-normal leading-6">
          {label}
          {inlineHint ? (
            <span className="text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
              {" "}
              {inlineHint}
            </span>
          ) : null}
        </Label>
      </div>
      {note ? (
        <p
          id={noteId}
          className="ml-8 text-xs text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}

/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/require-default-props */

"use client";

import { CircleAlert } from "lucide-react";
import * as React from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * A form field and the error pattern (DIAAT-550a, AC-X7; P:128-131, 546-553, 1686-1696).
 *
 * Label (13 px / 560), optional hint, then the error, then the control. Required is the
 * default and is not marked; an optional field says "(optional)" in its label.
 *
 * The error is the GOV.UK pattern: a message under the label (and hint) with an alert icon
 * and a visually hidden "Error: " prefix; the control gets `aria-invalid="true"` and an
 * `aria-describedby` that lists the message first; the wrapper gets a 4 px left border and
 * 12 px padding. Colour is never the only signal. Validate on submit, never by disabling the
 * submit button; `useFieldErrors` and `ErrorSummary` do the rest (summary, focus).
 *
 * Pass the control as a function of the props it needs, or as one element, which receives
 * them by `cloneElement` (the element's own `aria-describedby` is kept after ours):
 *
 *   <Field label="Case reference" error={errors.ref}>
 *     {(control) => <Input {...control} />}
 *   </Field>
 *
 * A group (radios, checkboxes, a date in parts) is `group`: a `fieldset` with a `legend`,
 * `aria-describedby` on the `fieldset`, and the children left as they are.
 */
export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

export interface FieldProps
  extends Omit<React.HTMLAttributes<HTMLElement>, "children" | "id"> {
  label: React.ReactNode;
  hint?: React.ReactNode;
  /** The message. Empty or `undefined` means no error. */
  error?: React.ReactNode;
  /** Adds "(optional)" to the label (AC-X7). Required is the default and has no mark. */
  optional?: boolean;
  /** The id of the control (or of the `fieldset` for a group). Default: generated. */
  id?: string;
  /** Render a `fieldset` and `legend` for a group of controls. */
  group?: boolean;
  children:
    | React.ReactElement<Partial<FieldControlProps>>
    | React.ReactNode
    | ((control: FieldControlProps) => React.ReactNode);
}

/** The id of a field's error message, given the id of its control. */
export const fieldErrorId = (id: string) => `${id}-error`;
/** The id of a field's hint, given the id of its control. */
export const fieldHintId = (id: string) => `${id}-hint`;

function FieldError({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  return (
    <p
      id={id}
      data-slot="field-error"
      className="flex items-center gap-1.5 text-[13px] font-semibold leading-snug text-[color:var(--bn-danger,hsl(var(--destructive)))]"
    >
      <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      <span>
        <span className="sr-only">Error: </span>
        {children}
      </span>
    </p>
  );
}

const OptionalTag = () => (
  <>
    {" "}
    <span
      data-slot="field-optional"
      className="font-normal text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
    >
      (optional)
    </span>
  </>
);

function Field({
  label,
  hint,
  error,
  optional = false,
  id: idProp,
  group = false,
  className,
  children,
  ...props
}: FieldProps) {
  const generated = React.useId().replace(/:/g, "");
  const id = idProp ?? `field-${generated}`;
  const hasError = !(error === undefined || error === null || error === "");
  const hasHint = !(hint === undefined || hint === null || hint === "");
  // The message first (P:1693), then the hint.
  const describedBy =
    [hasError ? fieldErrorId(id) : "", hasHint ? fieldHintId(id) : ""]
      .filter(Boolean)
      .join(" ") || undefined;

  const control: FieldControlProps = { id };
  if (describedBy) control["aria-describedby"] = describedBy;
  if (hasError && !group) control["aria-invalid"] = true;

  let body: React.ReactNode;
  if (typeof children === "function") {
    body = children(control);
  } else if (
    !group &&
    React.isValidElement<Partial<FieldControlProps>>(children)
  ) {
    const own = children.props["aria-describedby"];
    body = React.cloneElement(children, {
      ...control,
      "aria-describedby":
        [control["aria-describedby"], own].filter(Boolean).join(" ") ||
        undefined,
    });
  } else {
    body = children;
  }

  const base = "flex min-w-0 flex-col gap-1.5";
  // The 4 px bar and 12 px padding (P:550). The bar is also a shape, not only a colour: the
  // message, its icon and "Error: " say the same thing.
  const errorClass = hasError
    ? "border-l-4 border-[color:var(--bn-danger,hsl(var(--destructive)))] pl-3"
    : undefined;

  const message = hasError ? (
    <FieldError id={fieldErrorId(id)}>{error}</FieldError>
  ) : null;
  const hintNode = hasHint ? (
    <p
      id={fieldHintId(id)}
      data-slot="field-hint"
      className="-mt-0.5 text-[12.5px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]"
    >
      {hint}
    </p>
  ) : null;

  if (group) {
    return (
      <fieldset
        id={id}
        data-slot="field"
        data-invalid={hasError ? "true" : undefined}
        aria-describedby={describedBy}
        className={cn(base, "m-0 border-0 p-0", errorClass, className)}
        {...props}
      >
        <legend className="p-0 text-[length:var(--label-fs)] font-[weight:var(--label-fw)] [--label-fs:0.875rem] [--label-fw:500] [.bn_&]:[--label-fs:13px] [.bn_&]:[--label-fw:560]">
          {label}
          {optional ? <OptionalTag /> : null}
        </legend>
        {hintNode}
        {message}
        {body}
      </fieldset>
    );
  }

  return (
    <div
      data-slot="field"
      data-invalid={hasError ? "true" : undefined}
      className={cn(base, errorClass, className)}
      {...(props as React.HTMLAttributes<HTMLDivElement>)}
    >
      <Label htmlFor={id}>
        {label}
        {optional ? <OptionalTag /> : null}
      </Label>
      {hintNode}
      {message}
      {body}
    </div>
  );
}

export { Field, FieldError };

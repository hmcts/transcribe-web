"use client";

import { RefreshCcwIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  type AvailableTemplate,
  dateFormatMessage,
  hasAnswers,
  ownValue,
  type TemplateFormField,
  type TemplateValue,
  type TemplateValues,
  withPrefills,
} from "@/lib/templates-api";
import { DATE_FORMAT_HINT, isIsoDate } from "@/lib/typed-date";

/**
 * The Hearing Details form of an uploaded template (DIAAT-344): the judge chooses one
 * of the jurisdiction's templates, and fills the fields its admin set up, in their
 * order. BenchNotes fills the rest (written text, wording from the jurisdiction's
 * content lists, the judgment). A Choose one or Choose several question on a content
 * list offers its items by title. Either can offer "Other" (DIAAT-526): the judge
 * types their own answer, which is the answer itself (Choose one's text, or one more
 * entry in Choose several's).
 */

/** The Choose one value of "Other" while it is chosen: no option's (they are never
 * empty, nor start with a control character). */
const OTHER = "\u0000other";

/** What the judge types for "Other": as long as an option. */
const OTHER_MAX_LENGTH = 200;

function RequiredIndicator() {
  return (
    <>
      <span aria-hidden="true" className="ml-1 text-red-700 dark:text-red-300">
        *
      </span>
      <span className="sr-only"> required</span>
    </>
  );
}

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
  judgeName = "",
  yourDetailsHref,
}: {
  templates: AvailableTemplate[];
  templateId: string;
  onTemplateChange: (id: string) => void;
  values: TemplateValues;
  onValuesChange: (values: TemplateValues) => void;
  errors: Record<string, string>;
  /** Discard every answer (a dropdown or yes/no cannot be unanswered otherwise). */
  onClear: () => void;
  /** Its heading's level: 5 inside the admin area's preview (DIAAT-346). */
  headingLevel?: 2 | 5;
  /** The signed-in judge's name, for the fields that start with it (DIAAT-340). */
  judgeName?: string;
  /** Where the judge changes the name those fields start with (not in the admin's preview). */
  yourDetailsHref?: string;
}) {
  const template = templates.find((t) => t.id === templateId) ?? templates[0];
  const Heading = headingLevel === 5 ? "h5" : "h2";
  const set = (tag: string, value: TemplateValue | undefined) =>
    onValuesChange({ ...values, [tag]: value });
  // The judge's own answers, and the name in each field that starts with it until
  // they change it: it is not an answer of theirs until then.
  const shownValues = withPrefills(template, values, judgeName);

  return (
    <form className="space-y-6" noValidate onSubmit={(e) => e.preventDefault()}>
      <div className="flex items-center justify-between gap-2">
        <Heading className="text-lg font-semibold">Hearing details</Heading>
        {hasAnswers(values) && (
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            <RefreshCcwIcon className="mr-1 h-4 w-4" aria-hidden />
            Clear answers
          </Button>
        )}
      </div>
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

      {template.fields.map((field) => (
        <TemplateFieldInput
          key={`${template.id}:${field.tag}`}
          field={field}
          value={ownValue(shownValues, field.tag)}
          error={ownValue(errors, field.tag)}
          onChange={(value) => set(field.tag, value)}
          nameHref={
            field.prefill === "judge_name" ? yourDetailsHref : undefined
          }
        />
      ))}
    </form>
  );
}

function TemplateFieldInput({
  field,
  value,
  error: givenError,
  onChange,
  nameHref,
}: {
  field: TemplateFormField;
  value: TemplateValue | undefined;
  error?: string;
  onChange: (value: TemplateValue | undefined) => void;
  /** A field that starts with the judge's name: where they change that name. */
  nameHref?: string;
}) {
  // Not from the tag, which can hold spaces (an ID reference list would split it).
  const id = useId();
  // DIAAT-340: a typed date that is not one, once the judge moves on from it.
  const [leftDate, setLeftDate] = useState(false);
  // DIAAT-526: "Other" chosen, its text kept here as typed (Choose several), until
  // the answer is cleared.
  const [otherPicked, setOtherPicked] = useState(false);
  const [otherText, setOtherText] = useState("");
  // Choose several: the text typed is an option's value, put in the answer by typing
  // it, not by ticking the option.
  const [otherAdded, setOtherAdded] = useState(false);
  if (otherPicked && value === undefined) {
    setOtherPicked(false);
    setOtherText("");
    setOtherAdded(false);
  }
  const offered = new Set(field.options.map((option) => option.value));
  const error =
    givenError ??
    (leftDate &&
    field.type === "date" &&
    typeof value === "string" &&
    value.trim() !== "" &&
    !isIsoDate(value)
      ? dateFormatMessage(field.label)
      : undefined);
  const errorId = `${id}-error`;
  const labelId = `${id}-label`;
  const a11y = {
    "aria-describedby": error ? errorId : undefined,
    "aria-errormessage": error ? errorId : undefined,
    "aria-invalid": error ? true : undefined,
    "aria-required": field.required ? true : undefined,
  } as const;
  // DIAAT-438: a hidden title is still the field's name for screen readers.
  const titleClass = field.hide_label ? "sr-only" : undefined;
  const label = (
    <Label id={labelId} htmlFor={id} className={titleClass}>
      {field.label}
      {field.required && <RequiredIndicator />}
    </Label>
  );
  const message = error && (
    <p
      id={errorId}
      className="mt-1 text-xs font-medium text-red-600 dark:text-red-400"
    >
      {error}
    </p>
  );

  if (field.type === "multi_select" || field.type === "legal_issues") {
    const chosen = Array.isArray(value) ? value : [];
    // The options ticked: not one the judge typed under Other.
    const options = chosen.filter((v) => offered.has(v));
    if (otherPicked && otherAdded) {
      const at = options.indexOf(otherText);
      if (at >= 0) options.splice(at, 1);
    }
    const own = chosen.filter((v) => !offered.has(v));
    const otherShown = !!field.other && (otherPicked || own.length > 0);
    const typed = otherPicked ? otherText : (own[0] ?? "");
    const onTyped = (text: string) => {
      // An option's value typed out stays the judge's own, not a tick of that option.
      const added =
        text.trim() !== "" && offered.has(text) && !options.includes(text);
      setOtherPicked(true);
      setOtherText(text);
      setOtherAdded(added);
      onChange(
        text.trim() && (added || !offered.has(text))
          ? [...options, text]
          : options
      );
    };
    const otherId = `${id}-other`;
    return (
      <fieldset
        aria-labelledby={labelId}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? true : undefined}
        className="space-y-3"
      >
        <legend id={labelId} className={titleClass ?? "text-sm font-medium"}>
          {field.label}
          {field.required && <RequiredIndicator />}
        </legend>
        {field.options.map((option, index) => {
          const optionId = `${id}-option-${index}`;
          return (
            <div key={option.value} className="flex items-start gap-3">
              <Checkbox
                id={optionId}
                checked={options.includes(option.value)}
                onCheckedChange={(checked) => {
                  const ticked =
                    checked === true
                      ? [...options, option.value]
                      : options.filter((v) => v !== option.value);
                  const ownNow = otherAdded
                    ? [otherText]
                    : chosen.filter((v) => !offered.has(v));
                  if (otherPicked && option.value === otherText) {
                    // The option typed under Other: ticked, it is ticked, not
                    // typed; unticked, the judge's own answer is still there.
                    setOtherAdded(checked !== true);
                    onChange(
                      checked === true ? ticked : [...ticked, otherText]
                    );
                  } else {
                    onChange([...ticked, ...ownNow]);
                  }
                }}
              />
              <Label htmlFor={optionId} className="font-normal">
                {option.label}
              </Label>
            </div>
          );
        })}
        {field.other && (
          <div className="flex items-start gap-3">
            <Checkbox
              id={otherId}
              checked={otherShown}
              onCheckedChange={(checked) => {
                if (checked === true) {
                  setOtherPicked(true);
                  setOtherText(typed);
                  onChange(chosen);
                } else {
                  setOtherPicked(false);
                  setOtherText("");
                  setOtherAdded(false);
                  onChange(options);
                }
              }}
            />
            <Label htmlFor={otherId} className="font-normal">
              Other
            </Label>
          </div>
        )}
        {otherShown && (
          <OtherInput
            id={`${otherId}-text`}
            fieldLabel={field.label}
            value={typed}
            onChange={onTyped}
            errorId={error ? errorId : undefined}
          />
        )}
        {message}
      </fieldset>
    );
  }

  if (field.type === "yes_no") {
    return (
      <fieldset aria-labelledby={labelId} className="space-y-2">
        <legend id={labelId} className={titleClass ?? "text-sm font-medium"}>
          {field.label}
          {field.required && <RequiredIndicator />}
        </legend>
        <RadioGroup
          value={value === true ? "yes" : value === false ? "no" : ""}
          onValueChange={(v) => onChange(v === "yes")}
          {...a11y}
        >
          {(["yes", "no"] as const).map((choice) => (
            <div key={choice} className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-${choice}`} value={choice} />
              <Label htmlFor={`${id}-${choice}`} className="font-normal">
                {choice === "yes" ? "Yes" : "No"}
              </Label>
            </div>
          ))}
        </RadioGroup>
        {message}
      </fieldset>
    );
  }

  return (
    <div className="space-y-2">
      {label}
      {field.type === "date" ? (
        <>
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {DATE_FORMAT_HINT}
          </p>
          <DateInput
            id={id}
            label={field.label}
            value={typeof value === "string" ? value : undefined}
            onChange={(v) => {
              setLeftDate(false);
              onChange(v);
            }}
            onBlur={() => setLeftDate(true)}
            hintId={`${id}-hint`}
            errorId={error ? errorId : undefined}
            aria-invalid={a11y["aria-invalid"]}
            aria-required={a11y["aria-required"]}
          />
        </>
      ) : field.type === "dropdown" ? (
        <ChooseOne
          id={id}
          field={field}
          value={typeof value === "string" ? value : ""}
          otherShown={
            !!field.other &&
            (otherPicked ||
              (typeof value === "string" &&
                value.trim() !== "" &&
                !offered.has(value)))
          }
          onOther={setOtherPicked}
          onChange={onChange}
          a11y={a11y}
        />
      ) : field.type === "long_text" ? (
        // Several paragraphs: each line prints as one.
        <Textarea
          id={id}
          rows={5}
          maxLength={50000}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          {...a11y}
        />
      ) : (
        <Input
          id={id}
          type="text"
          inputMode={field.type === "number" ? "decimal" : undefined}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          {...a11y}
          aria-describedby={
            [nameHref ? `${id}-name-hint` : "", a11y["aria-describedby"] ?? ""]
              .filter(Boolean)
              .join(" ") || undefined
          }
        />
      )}
      {nameHref && (
        <p id={`${id}-name-hint`} className="text-xs text-muted-foreground">
          Filled in with your name.{" "}
          <a
            href={nameHref}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            Change how your name appears (opens in a new tab)
          </a>
        </p>
      )}
      {message}
    </div>
  );
}

function ChooseOne({
  id,
  field,
  value,
  otherShown,
  onOther,
  onChange,
  a11y,
}: {
  id: string;
  field: TemplateFormField;
  value: string;
  /** "Other" is chosen: the value is what the judge typed. */
  otherShown: boolean;
  onOther: (picked: boolean) => void;
  onChange: (value: TemplateValue | undefined) => void;
  a11y: {
    "aria-describedby"?: string;
    "aria-errormessage"?: string;
    "aria-invalid"?: true;
    "aria-required"?: true;
  };
}) {
  return (
    <>
      <Select
        value={otherShown ? OTHER : value}
        onValueChange={(v) => {
          if (v === OTHER) {
            onOther(true);
            // Typed text kept; an option chosen before is not the judge's own.
            onChange(field.options.some((o) => o.value === value) ? "" : value);
          } else {
            onOther(false);
            onChange(v);
          }
        }}
      >
        <SelectTrigger id={id} {...a11y}>
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          {field.options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
          {field.other && <SelectItem value={OTHER}>Other</SelectItem>}
        </SelectContent>
      </Select>
      {otherShown && (
        <OtherInput
          id={`${id}-other-text`}
          fieldLabel={field.label}
          value={value}
          onChange={(text) => {
            // A restored answer of the judge's own stays Other while it is edited.
            onOther(true);
            onChange(text);
          }}
          errorId={a11y["aria-errormessage"]}
        />
      )}
    </>
  );
}

/** DIAAT-526: the judge's own answer, when "Other" is chosen. */
function OtherInput({
  id,
  fieldLabel,
  value,
  onChange,
  errorId,
}: {
  id: string;
  fieldLabel: string;
  value: string;
  onChange: (text: string) => void;
  /** The question's error message, when it has one: this box's too. */
  errorId?: string;
}) {
  return (
    <div className="space-y-1 pl-7">
      <Label htmlFor={id} className="text-sm font-normal">
        Your answer <span className="sr-only">for {fieldLabel}</span>
      </Label>
      <Input
        id={id}
        type="text"
        maxLength={OTHER_MAX_LENGTH}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        aria-errormessage={errorId}
      />
    </div>
  );
}

"use client";

import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CASE_REFERENCE_EXAMPLE_MAX,
  CASE_REFERENCE_NAME_MAX,
  DICTATION_GUIDANCE_MAX,
  type SettingsField,
  type SettingsValues,
} from "@/lib/manage/jurisdiction-settings";

/**
 * The "Wording" fieldset of Manage > Jurisdictions > Add and Edit (M-8, S-6.12, D36;
 * P:4066-4084): what a case reference is called, an example, and what to do if dictation stops.
 * The legend is the `h2`. The prototype's "Wording and privacy" is renamed because no privacy
 * setting ships (D12).
 *
 * The party names and Welsh controls (P:4075-4081) are not rendered (D11, D12, D36): they come
 * with manageother-25 and 26 once their flags are on. The fields are controlled; the page owns
 * the values and the errors (`useFieldErrors`), so the error summary links reach them.
 */

export interface WordingFieldsetProps {
  values: SettingsValues;
  onChange: (field: SettingsField, value: string) => void;
  /** The control's id for the error summary and the checklist links. */
  idFor: (field: SettingsField) => string;
  errors: Partial<Record<SettingsField, string>>;
  /** False for an API that has no example setting (nothing would store it). */
  showExample?: boolean;
}

const MUTED = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";

export function WordingFieldset({
  values,
  onChange,
  idFor,
  errors,
  showExample = true,
}: WordingFieldsetProps) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0" data-slot="wording-fieldset">
      <legend className="mb-1 p-0">
        <h2 className="text-[17px] font-semibold">Wording</h2>
      </legend>
      <p className={`mb-4 max-w-[660px] text-sm ${MUTED}`}>
        Settings that are the same across the whole jurisdiction. Anything that
        differs by document, such as the document’s name, party roles or judge
        titles, is set in its templates.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={idFor("caseReferenceName")}
          label="What a case reference is called"
          hint="Used in the hearings list, search and upload, for example “Appeal number” or “Claim number”"
          error={errors.caseReferenceName}
        >
          {(control) => (
            <Input
              {...control}
              value={values.caseReferenceName}
              onChange={(event) =>
                onChange("caseReferenceName", event.target.value)
              }
              maxLength={CASE_REFERENCE_NAME_MAX}
              autoComplete="off"
            />
          )}
        </Field>
        {showExample ? (
          <Field
            id={idFor("caseReferenceExample")}
            label="An example reference"
            optional
            hint="Shown as a hint, for example PA/01234/2026"
            error={errors.caseReferenceExample}
          >
            {(control) => (
              <Input
                {...control}
                value={values.caseReferenceExample}
                onChange={(event) =>
                  onChange("caseReferenceExample", event.target.value)
                }
                maxLength={CASE_REFERENCE_EXAMPLE_MAX}
                autoComplete="off"
              />
            )}
          </Field>
        ) : null}
        <Field
          id={idFor("dictationStopGuidance")}
          label="What to do if dictation stops"
          optional
          hint="Shown to judges when the speech connection is lost. Say what the fallback is here, for example a Tascam, the clerk, or the court’s recording."
          error={errors.dictationStopGuidance}
          className="sm:col-span-2"
        >
          {(control) => (
            <Textarea
              {...control}
              value={values.dictationStopGuidance}
              onChange={(event) =>
                onChange("dictationStopGuidance", event.target.value)
              }
              maxLength={DICTATION_GUIDANCE_MAX}
            />
          )}
        </Field>
      </div>
    </fieldset>
  );
}

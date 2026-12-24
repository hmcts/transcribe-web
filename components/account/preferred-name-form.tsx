"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, fieldErrorId } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { nameProblem, PREFERRED_NAME_MAX, tidyName } from "@/lib/judge-name";
import { toast } from "@/lib/toast";
import { useUserSettings } from "@/providers/user-settings";

export const NAME_LABEL = "Name on hearing documents";

export const NAME_HINT =
  "As you want it in the Name field on Hearing Details, for example HHJ Alice Smith. It is used for your hearings from now on: documents already made do not change.";

/** What a page needs to show an error summary for the field. */
export type NameProblem = { message: string; fieldId: string };

/**
 * The judge's name on hearing documents, saved against them (`preferred_name`).
 * Used by Your details and by the question asked the first time they record.
 */
export function PreferredNameForm({
  initial,
  submitLabel,
  onSaved,
  secondary,
  onProblemChange,
  status,
}: {
  /** What the field starts with. */
  initial: string;
  submitLabel: string;
  onSaved?: (name: string) => void;
  /** Another button beside Save (the first-use question's "Not now"). */
  secondary?: React.ReactNode;
  /**
   * Told when the name is found wrong on Save (with the field to link to) and
   * again with null once it is being fixed or saved. A page uses it for its error
   * summary and title; the first-use question does not, so it is unchanged.
   */
  onProblemChange?: (problem: NameProblem | null) => void;
  /** Read-only text between the field and the buttons (Your details: the name now). */
  status?: React.ReactNode;
}) {
  const id = useId();
  const { updateUserSettings } = useUserSettings();
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Why the last save failed. The error toast says it too and stays until dismissed; this is
  // the same text on the page, so nobody depends on the toast (D24).
  const [saveError, setSaveError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldId = `${id}-name`;

  function report(next: string | null) {
    setProblem(next);
    onProblemChange?.(next ? { message: next, fieldId } : null);
  }

  async function save() {
    const found = nameProblem(text);
    report(found);
    if (found) {
      // A page with an error summary lets the summary take focus (it links back to the field);
      // the first-use question has none, so the field takes it.
      if (!onProblemChange) inputRef.current?.focus();
      return;
    }
    const name = tidyName(text);
    setSaveError(null);
    setBusy(true);
    try {
      await updateUserSettings({ preferred_name: name });
      setText(name);
      toast.success(`Saved. Your hearings will show your name as ${name}.`);
      onSaved?.(name);
    } catch (error) {
      const words =
        error instanceof Error
          ? error.message
          : "Your details could not be saved. Try again.";
      setSaveError(words);
      toast.error(words);
    } finally {
      setBusy(false);
    }
  }

  const errorId = fieldErrorId(fieldId);
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
    >
      <Field
        id={fieldId}
        label={NAME_LABEL}
        hint={NAME_HINT}
        error={problem ?? undefined}
      >
        {(control) => (
          <Input
            {...control}
            ref={inputRef}
            value={text}
            maxLength={PREFERRED_NAME_MAX}
            autoComplete="name"
            disabled={busy}
            className={problem ? "border-destructive" : undefined}
            onChange={(e) => {
              setText(e.target.value);
              if (problem) report(null);
              if (saveError) setSaveError(null);
            }}
            aria-errormessage={problem ? errorId : undefined}
            aria-required
          />
        )}
      </Field>
      {status}
      {saveError && (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-sm font-medium text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <span className="sr-only">Error: </span>
            {saveError}
          </span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy && (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
          )}
          {submitLabel}
        </Button>
        {secondary}
      </div>
    </form>
  );
}

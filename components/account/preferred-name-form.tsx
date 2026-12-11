"use client";

import { Loader2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { nameProblem, PREFERRED_NAME_MAX, tidyName } from "@/lib/judge-name";
import { useUserSettings } from "@/providers/user-settings";

export const NAME_LABEL = "Name on hearing documents";

export const NAME_HINT =
  "As you want it in the Name field on Hearing Details, for example HHJ Alice Smith. It is used for your hearings from now on: documents already made do not change.";

/**
 * The judge's name on hearing documents, saved against them (`preferred_name`).
 * Used by Your details and by the question asked the first time they record.
 */
export function PreferredNameForm({
  initial,
  submitLabel,
  onSaved,
  secondary,
}: {
  /** What the field starts with. */
  initial: string;
  submitLabel: string;
  onSaved?: (name: string) => void;
  /** Another button beside Save (the first-use question's "Not now"). */
  secondary?: React.ReactNode;
}) {
  const id = useId();
  const { updateUserSettings } = useUserSettings();
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const found = nameProblem(text);
    setProblem(found);
    if (found) return;
    const name = tidyName(text);
    setBusy(true);
    try {
      await updateUserSettings({ preferred_name: name });
      setText(name);
      toast.success(`Saved. Your hearings will show your name as ${name}.`);
      onSaved?.(name);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Your details could not be saved. Try again."
      );
    } finally {
      setBusy(false);
    }
  }

  const errorId = `${id}-error`;
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
    >
      <div className="space-y-2">
        <Label htmlFor={`${id}-name`}>{NAME_LABEL}</Label>
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {NAME_HINT}
        </p>
        <Input
          id={`${id}-name`}
          value={text}
          maxLength={PREFERRED_NAME_MAX}
          autoComplete="name"
          disabled={busy}
          onChange={(e) => {
            setText(e.target.value);
            if (problem) setProblem(null);
          }}
          aria-describedby={problem ? `${id}-hint ${errorId}` : `${id}-hint`}
          aria-invalid={problem ? true : undefined}
          aria-errormessage={problem ? errorId : undefined}
          aria-required
        />
        {problem && (
          <p id={errorId} className="text-sm font-medium text-destructive">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
          {submitLabel}
        </Button>
        {secondary}
      </div>
    </form>
  );
}

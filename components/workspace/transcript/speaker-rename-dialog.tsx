"use client";

import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

/**
 * What "every passage by this speaker" covers, in words (DIAAT-557, DIAAT-428). Speaker names are
 * kept per day, so the live API renames only the passages of the day the passage is in; the
 * prototype's "on every day" is not true and is not said (BD-workspace-7-3). With one day the
 * recording is the whole of it.
 */
export function everyPassageLabel(multiDay: boolean, count: number): string {
  return `Every passage by this speaker ${
    multiDay ? "on this day" : "in this recording"
  } (${count})`;
}

export interface SpeakerRenameDialogProps {
  open: boolean;
  speaker: string;
  /** The name being typed. */
  value: string;
  onChange: (value: string) => void;
  /** Saves with `applyToAll` set from the scope the person chose. */
  onReplace: (applyToAll: boolean) => void;
  onCancel: () => void;
  error: string | null;
  saving: boolean;
  /** A change elsewhere on the page holds this one: the name can be typed, not saved. */
  paused?: boolean;
  /** How many passages of this day carry this speaker's name. */
  count: number;
  /** The hearing has several days. */
  multiDay: boolean;
}

/**
 * The Rename speaker dialog (DIAAT-557, prototype 2697-2705): a field "Name" and the scope
 * "Just this passage" / "Every passage by this speaker ...". The save logic is the live row's
 * (`renameSpeaker`), unchanged: this is its form, in a dialog.
 */
export function SpeakerRenameDialog({
  open,
  speaker,
  value,
  onChange,
  onReplace,
  onCancel,
  error,
  saving,
  paused = false,
  count,
  multiDay,
}: SpeakerRenameDialogProps) {
  const id = useId();
  const inputId = `${id}-name`;
  const errorId = `${id}-error`;
  const [scope, setScope] = useState<"one" | "all">("one");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving || paused) return;
    onReplace(scope === "all");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // A save in flight cannot be walked away from: the person would not see it fail.
        if (!next && !saving) onCancel();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogTitle>Rename speaker</DialogTitle>
            <DialogDescription>
              Change the name shown for {speaker}.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor={inputId} className="text-sm font-medium">
                Name
              </label>
              <Input
                id={inputId}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                readOnly={saving}
                maxLength={200}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Change</legend>
              <RadioGroup
                value={scope}
                onValueChange={(next) => setScope(next as "one" | "all")}
                disabled={saving}
              >
                <span className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value="one" id={`${id}-one`} />
                  <label htmlFor={`${id}-one`}>Just this passage</label>
                </span>
                <span className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value="all" id={`${id}-all`} />
                  <label htmlFor={`${id}-all`}>
                    {everyPassageLabel(multiDay, count)}
                  </label>
                </span>
              </RadioGroup>
            </fieldset>
            {error ? (
              <p
                id={errorId}
                role="alert"
                className="text-sm font-medium text-destructive"
              >
                {error}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || paused}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

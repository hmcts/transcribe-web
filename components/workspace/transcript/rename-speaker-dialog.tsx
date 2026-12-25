"use client";

import { useRef, useState } from "react";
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
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const NO_NAME = "Enter a speaker name";
// The live words (`transcript-segment.tsx`).
const NOT_SAVED = "The speaker name could not be saved. Try again.";

/**
 * "Rename speaker" from the About this recording drawer (DIAAT-557). From the list of speakers
 * there is no single passage, so there is no "just this passage" choice: the name is changed on
 * every passage of that speaker on this day.
 *
 * A speaker's name is per day (DIAAT-428, Done), so the words say so: with several days this
 * names the day and says the other days keep theirs; with one they say "in this recording". The
 * prototype says a rename applies "on every day"; that is not what the service does.
 */
export function RenameSpeakerDialog({
  speaker,
  dayName,
  open,
  onOpenChange,
  onRename,
}: {
  speaker: string;
  /** The day, when the hearing has several; none for a one-day hearing. */
  dayName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(speaker);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  const scope = dayName
    ? `This changes every passage by ${speaker} on ${dayName}. The other days keep the names they have.`
    : `This changes every passage by ${speaker} in this recording.`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy.current) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError(NO_NAME);
      return;
    }
    if (trimmed === speaker) {
      onOpenChange(false);
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      await onRename(trimmed);
      onOpenChange(false);
    } catch {
      setError(NOT_SAVED);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      // Not while the name is being saved: Escape must not hide a request still in flight.
      onOpenChange={(next) => {
        if (saving && !next) return;
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>Rename speaker</DialogTitle>
            <DialogDescription>{scope}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Name" error={error}>
              <Input
                autoComplete="off"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

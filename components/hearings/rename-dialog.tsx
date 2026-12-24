"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  checkName,
  RENAME_DESCRIPTION,
  renameTitle,
} from "@/lib/hearings/actions";

// DIAAT-548b: rename a dictation from the Hearings list (P:2307). The name is
// the one the person sees in the list; the case reference of a recording is
// changed on its hearing page, so recording rows never open this (D41).
//
// - Enter saves (a form), an empty name is refused inline (AC-X7: the live
//   dialog toasted). The name is the kit's `Field`: the error sits under the
//   label with its icon, is in the input's `aria-describedby`, and focus goes
//   back to the input so it is read.
// - Focus goes back to the row's menu button when it closes, whichever way it
//   closes, because the menu item that opened it no longer exists.

export function RenameDialog({
  open,
  reference,
  initialName,
  onSave,
  onClose,
  returnFocus,
}: {
  open: boolean;
  /** What the row is called now: the title and the menu's accessible name. */
  reference: string;
  initialName: string;
  /** Saves; rejects when it could not. The dialog stays open on a rejection. */
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
  /** Where focus goes on close. */
  returnFocus: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Each opening starts from the row's current name.
  useEffect(() => {
    if (open) {
      setName(initialName);
      setError(null);
      setSaving(false);
    }
  }, [open, initialName]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const checked = checkName(name);
    if (!checked.ok) {
      setError(checked.error);
      input.current?.focus();
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(checked.name);
    } catch {
      // The caller has said why (a toast that stays); the dialog stays open.
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{renameTitle(reference)}</DialogTitle>
            <DialogDescription>{RENAME_DESCRIPTION}</DialogDescription>
          </DialogHeader>
          <Field label="Name" error={error}>
            {(control) => (
              <Input
                {...control}
                ref={input}
                value={name}
                autoComplete="off"
                onChange={(event) => {
                  setName(event.target.value);
                  if (error) setError(null);
                }}
              />
            )}
          </Field>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { PlusIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { announce } from "@/lib/announce";
import { DEFAULT_GROUP } from "@/lib/template-editing";

export const ENTER_A_GROUP_NAME = "Enter a name for the group";
export const GROUP_NAME_TAKEN =
  "This template already has a group with that name";
// The API's limit on a group's name (`TemplateField.group`).
export const GROUP_NAME_LIMIT = 64;

/**
 * "Add a group of questions" (DIAAT-563 T-8, S-4.5, prototype lines 3566 to 3573): the button
 * and its dialog. A group is a headed section of the hearing's Details form; one is added by
 * naming it and then moving questions into it, so it exists only as the `group` of the questions
 * in it (SD-4) and an empty one is not saved. Errors are the AC-X7 pattern, validated on submit
 * (the button is never disabled): an error summary that takes focus, and the message under the
 * field. A name is taken if any group of the template, the default "Questions" included, has it,
 * whatever the case.
 *
 * On success the dialog closes, focus returns to the button and "Group {name} added" is said.
 */
export function AddGroupDialog({
  groups,
  onAdd,
}: {
  /** The names of the template's groups, as shown (the default group's included). */
  groups: readonly string[];
  /** The name was accepted: the editor adds the group. */
  onAdd: (name: string) => void;
}) {
  const id = useId().replace(/:/g, "");
  const nameId = `${id}-name`;
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [attempt, setAttempt] = useState(0);

  function change(next: boolean) {
    setOpen(next);
    if (!next) {
      setName("");
      setError(undefined);
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    const taken = [DEFAULT_GROUP, ...groups].some(
      (g) => g.toLowerCase() === trimmed.toLowerCase()
    );
    const found = !trimmed ? ENTER_A_GROUP_NAME : taken ? GROUP_NAME_TAKEN : "";
    if (found) {
      setError(found);
      setAttempt((n) => n + 1);
      return;
    }
    onAdd(trimmed);
    change(false);
    announce(`Group ${trimmed} added`);
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button ref={button} type="button" variant="outline" size="sm">
          <PlusIcon aria-hidden="true" className="mr-1 size-4" />
          Add a group of questions
        </Button>
      </DialogTrigger>
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(nameId)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          // The button is the same element, but say where focus goes rather than leave it
          // to the dialog's bookkeeping.
          event.preventDefault();
          button.current?.focus();
        }}
      >
        <form onSubmit={submit} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>Add a group of questions</DialogTitle>
            <DialogDescription>
              Groups are the headed sections of the hearing’s Details form, for
              example “Parties”.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <ErrorSummary
              headingLevel={3}
              focusKey={attempt}
              errors={error ? [{ id: nameId, message: error }] : []}
            />
            <Field id={nameId} label="Group name" error={error}>
              {(control) => (
                <Input
                  {...control}
                  value={name}
                  maxLength={GROUP_NAME_LIMIT}
                  autoComplete="off"
                  onChange={(event) => {
                    setName(event.target.value);
                    if (error) setError(undefined);
                  }}
                />
              )}
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => change(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Add group</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

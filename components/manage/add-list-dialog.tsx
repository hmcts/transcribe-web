"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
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
import {
  AdminApiError,
  type ContentList,
  createContentList,
  describeLegalWordingError,
} from "@/lib/admin-api";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import {
  ENTER_A_LIST_NAME,
  FIRST_PART,
  nameTaken,
} from "@/lib/manage/content-lists";
import { toast } from "@/lib/toast";

export const NAME_TAKEN = "This jurisdiction already has a list with that name";

/**
 * "Add a content list" (P:3869-3873): a name, then the list is made with one long-text part
 * called "Text" (the prototype's start) and opens, ready for its parts and items. Errors are
 * the AC-X7 pattern: validated on submit, never by disabling the button. The jurisdiction
 * already having a list of that name is checked here against the lists the page holds and
 * again by the API (its refusal for a duplicate name is shown on the same field).
 */
export function AddListDialog({
  open,
  onOpenChange,
  lists,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lists: readonly ContentList[];
  /** The list was made: the page loads again and opens it. */
  onAdded: (list: ContentList) => Promise<void>;
}) {
  const id = useId().replace(/:/g, "");
  const nameId = `${id}-name`;
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  // The list was made: the page puts focus on its heading, not back on the button that opened this.
  const added = useRef(false);
  // Controlled with no trigger, so Radix has nothing to return focus to: remember what had focus
  // when this opened (before Radix moves it into the dialog) and put it back on Escape or Cancel.
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const content = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      const active = document.activeElement;
      opener.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : null;
    }
    wasOpen.current = open;
  }, [open]);

  const close = (next: boolean) => {
    if (busy && !next) return;
    if (!next) {
      setName("");
      setError(undefined);
    }
    onOpenChange(next);
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    const found = !trimmed
      ? ENTER_A_LIST_NAME
      : nameTaken(lists, trimmed)
        ? NAME_TAKEN
        : undefined;
    if (found) {
      setError(found);
      document.getElementById(nameId)?.focus();
      return;
    }
    setBusy(true);
    try {
      const saved = await holdJurisdictionSwitch(
        createContentList({ name: trimmed, parts: [{ ...FIRST_PART }] })
      );
      setName("");
      setError(undefined);
      added.current = true;
      onOpenChange(false);
      await onAdded(saved);
    } catch (err) {
      const refused =
        err instanceof AdminApiError &&
        (err.status === 409 || err.status === 422);
      if (refused) {
        setError(describeLegalWordingError(err, undefined, NAME_TAKEN));
        document.getElementById(nameId)?.focus();
      } else {
        toast.error(describeLegalWordingError(err, undefined, "Save failed"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        ref={content}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(nameId)?.focus();
        }}
        onCloseAutoFocus={(event) => {
          const target = opener.current;
          opener.current = null;
          if (added.current) {
            added.current = false;
            event.preventDefault();
            return;
          }
          // Only when nobody has taken focus on purpose (it is on the body, or still inside the
          // closing dialog).
          const active = document.activeElement;
          const nobodyTookFocus =
            !active ||
            active === document.body ||
            !!content.current?.contains(active);
          if (!nobodyTookFocus) return;
          event.preventDefault();
          if (target?.isConnected) target.focus();
        }}
      >
        <form onSubmit={submit} noValidate className="contents">
          <DialogHeader>
            <DialogTitle>Add a content list</DialogTitle>
            <DialogDescription>
              For example “Hearing types” or “Documents considered”. You add its
              parts and items next.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field id={nameId} label="Name" error={error}>
              {(control) => (
                <Input
                  {...control}
                  value={name}
                  maxLength={200}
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
              disabled={busy}
              onClick={() => close(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Add list
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

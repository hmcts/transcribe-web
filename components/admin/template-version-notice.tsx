"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { message } from "@/lib/template-editing";
import {
  discardConfirm,
  discardedToast,
  discardLabel,
  discardTitle,
  type InProgress,
  KEEP_VERSION,
  listVersionLine,
  liveEditorDiscardText,
  liveEditorVersionText,
  liveEditorVersionTitle,
  versionInProgress,
} from "@/lib/template-versioning";
import { type AdminTemplate, discardRevision } from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/** Under the status in the list of templates, which is the live version's: nothing when none is waiting. */
export function WaitingVersionLine({ template }: { template: AdminTemplate }) {
  const waiting = versionInProgress(template);
  if (!waiting) return null;
  return (
    <span className="block text-xs text-muted-foreground">
      {listVersionLine(waiting)}
    </span>
  );
}

/** The editor reopens from the answer, and the button goes with the version: its heading takes focus. */
function focusHeading() {
  const heading = document.getElementById("template-fields-heading");
  if (!heading) return;
  heading.setAttribute("tabindex", "-1");
  heading.addEventListener("blur", () => heading.removeAttribute("tabindex"), {
    once: true,
  });
  heading.focus();
}

/**
 * The live Templates editor (the redesign off, DIAAT-547) on a Live template that has a version in
 * progress, made while the redesign and `template_versioning` were on. The API honours the version
 * whatever the flags say (D32): judges get the live one, a save goes to the one in progress, and the
 * template's own stage cannot move. This says so, and offers the one way out this editor has: discard
 * it. There is no publishing here: that is the Publish step of the redesigned pages.
 */
export function TemplateVersionNotice({
  code,
  template,
  state,
  unsaved,
  disabled,
  onBusy,
  onDiscarded,
}: {
  code: string;
  template: AdminTemplate;
  state: InProgress;
  /** Edits not saved yet: discarding drops them too, so the confirm says so. */
  unsaved: boolean;
  /** A save, a new file, a delete or going back is under way. */
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  /** The API's copy, which is the live version's content again. */
  onDiscarded: (saved: AdminTemplate) => void;
}) {
  const id = useId();
  const [refusal, setRefusal] = useState<string | null>(null);

  async function discard() {
    setRefusal(null);
    onBusy(true);
    try {
      const saved = await discardRevision(code, template.id, template.version);
      toast.success(discardedToast(state.n, state.m));
      onDiscarded(saved);
      setTimeout(focusHeading, 0);
    } catch (err) {
      // The dialog stays open and says what the API said.
      setRefusal(message(err));
      throw err;
    } finally {
      onBusy(false);
    }
  }

  return (
    <section
      aria-labelledby={id}
      className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950"
    >
      <p id={id} className="font-medium">
        {liveEditorVersionTitle(state)}
      </p>
      {liveEditorVersionText(state).map((line) => (
        <p key={line}>{line}</p>
      ))}
      <ConfirmDialog
        trigger={
          <Button type="button" size="sm" variant="outline" disabled={disabled}>
            {discardLabel(state.n)}
          </Button>
        }
        title={discardTitle(state.n)}
        description={liveEditorDiscardText(state, unsaved)}
        cancelLabel={KEEP_VERSION}
        confirmLabel={discardConfirm(state.n)}
        destructive
        onOpenChange={(open) => {
          if (!open) setRefusal(null);
        }}
        onConfirm={discard}
      >
        {refusal ? (
          <p role="alert" className="text-sm text-destructive">
            {refusal}
          </p>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}

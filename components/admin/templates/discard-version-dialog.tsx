"use client";

import { useState } from "react";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { message } from "@/lib/template-editing";
import {
  discardConfirm,
  discardedToast,
  discardLabel,
  discardText,
  discardTitle,
  type InProgress,
  KEEP_VERSION,
} from "@/lib/template-versioning";
import { type AdminTemplate, discardRevision } from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/** The page's `h1` takes focus after a change that does not change the pathname. */
function focusHeading() {
  document
    .querySelector<HTMLElement>('[data-slot="template-frame"] h1')
    ?.focus();
}

/**
 * "Discard version {n}…" (DIAAT-563 T-13, S-6.11, analyst 1.4; prototype lines 3575 to 3589): a
 * button in the notice of a version in progress (`secondary`) and in the footer of its Publish
 * step (`ghost danger`, apart from Save, AC-X13), each opening the same named confirm.
 *
 * **Keep it** takes focus first, so Enter does not discard by accident. Confirming calls the API,
 * which puts the live version's content back as the working copy and leaves judges untouched;
 * the editor then reopens from its answer (`applySaved`), with a toast and focus on the `h1`
 * (the button and the notice go with the version, so there is nothing else to return focus to).
 * A refusal (a change made meanwhile, 409, or no version in progress any more) is shown in the
 * dialog, which stays open. The version numbers are those the API's latest answer gave.
 */
export function DiscardVersionAction({
  template,
  state,
  placement,
}: {
  template: AdminTemplate;
  state: InProgress;
  /** `notice`: a secondary button in the notice. `footer`: a ghost danger button in the Publish step. */
  placement: "notice" | "footer";
}) {
  const { code, busy, setBusy, applySaved } = useTemplates();
  const [refusal, setRefusal] = useState<string | null>(null);

  async function confirm() {
    if (code === null) return;
    setRefusal(null);
    setBusy(true);
    let saved: AdminTemplate;
    try {
      saved = await discardRevision(code, template.id, template.version);
    } catch (err) {
      // Say what the API says and keep the dialog (and the editor) open.
      setRefusal(message(err));
      throw err;
    } finally {
      setBusy(false);
    }
    applySaved(saved);
    toast.success(discardedToast(state.n, state.m));
    // The notice and this dialog are gone once the editor has reopened from the live content.
    setTimeout(focusHeading, 0);
  }

  const trigger = (
    <Button
      type="button"
      variant={placement === "footer" ? "danger" : "outline"}
      size={placement === "footer" ? "default" : "sm"}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      {discardLabel(state.n)}
    </Button>
  );

  return (
    <ConfirmDialog
      trigger={trigger}
      title={discardTitle(state.n)}
      description={discardText(state.m)}
      cancelLabel={KEEP_VERSION}
      confirmLabel={discardConfirm(state.n)}
      destructive
      onOpenChange={(open) => {
        if (!open) setRefusal(null);
      }}
      onConfirm={confirm}
    >
      {refusal ? (
        <p
          role="alert"
          className="text-sm text-[color:var(--bn-danger,hsl(var(--destructive)))]"
        >
          {refusal}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

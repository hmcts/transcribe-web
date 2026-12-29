"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTemplates } from "@/components/admin/templates/template-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DELETE_BUTTON,
  DELETE_CONFIRM,
  DELETE_TEXT,
  deletedToast,
  deleteTitle,
  goToPublishLabel,
  isNotDraftRefusal,
  KEEP_IT,
  moveToDraftText,
  moveToDraftTitle,
  mustMoveToDraftFirst,
} from "@/lib/template-delete";
import { message } from "@/lib/template-editing";
import { templateHref, templatesHref } from "@/lib/template-routes";
import { type AdminTemplate, deleteTemplate } from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/**
 * "Delete template…" in the header of a template's pages (DIAAT-563 T-11, S-6.6, DIAAT-528,
 * AC-X13): a ghost danger button that is never beside Save and always asks first, by name.
 *
 * - Not in Draft, or a version in progress: a dialog that says to move it to Draft first and
 *   links to Publish (SD-10: with a version in progress it says to discard that first, which
 *   the prototype's dialog did not, sending the person to a step that cannot move the template).
 * - In Draft: a dialog that names the template and the jurisdiction. "Keep it" takes focus
 *   first, so Enter does not delete by accident. A page that is stale (the API says it is not
 *   a Draft) shows the API's words in the dialog; any other failure is a toast and the
 *   editor stays.
 *
 * After a delete the person goes to the list, whose `h1` takes focus (`RouteFocus`); the row
 * is taken out of the provider's list as the template's page goes, so the page never shows
 * "Template not found" for the template that was just deleted.
 */
export function DeleteTemplateAction({
  template,
}: {
  template: AdminTemplate;
}) {
  const { busy } = useTemplates();
  // A save, a new file or a go-back in flight: the template's version is about to change.
  const trigger = (
    <Button
      type="button"
      variant="danger"
      size="sm"
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      {DELETE_BUTTON}
    </Button>
  );
  return mustMoveToDraftFirst(template) ? (
    <MoveToDraftFirst template={template} trigger={trigger} />
  ) : (
    <ConfirmDelete template={template} trigger={trigger} />
  );
}

function MoveToDraftFirst({
  template,
  trigger,
}: {
  template: AdminTemplate;
  trigger: React.ReactNode;
}) {
  const { why, discard } = moveToDraftText(template);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{moveToDraftTitle(template.name)}</AlertDialogTitle>
          <AlertDialogDescription>
            {why}
            {discard ? ` ${discard}` : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction asChild>
            <Link href={templateHref(template.id, "publish")}>
              {goToPublishLabel()}
            </Link>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmDelete({
  template,
  trigger,
}: {
  template: AdminTemplate;
  trigger: React.ReactNode;
}) {
  const router = useRouter();
  const { code, jurisdictionName, removeTemplate, setBusy } = useTemplates();
  const [refusal, setRefusal] = useState<string | null>(null);

  // The row leaves the list when this page goes (the navigation has completed), not before:
  // taking it out first would show "Template not found" for the template just deleted.
  const deleted = useRef<string | null>(null);
  const remove = useRef(removeTemplate);
  remove.current = removeTemplate;
  useEffect(
    () => () => {
      if (deleted.current !== null) remove.current(deleted.current);
    },
    []
  );

  async function confirm() {
    if (code === null) return;
    setRefusal(null);
    setBusy(true);
    try {
      await deleteTemplate(code, template.id);
    } catch (err) {
      if (isNotDraftRefusal(err)) {
        // A stale page: say what the API says and keep the dialog open (and the editor).
        setRefusal(err.message);
        throw err;
      }
      toast.error(message(err));
      return;
    } finally {
      setBusy(false);
    }
    deleted.current = template.id;
    toast.success(deletedToast(template.name));
    router.push(templatesHref());
  }

  return (
    <ConfirmDialog
      trigger={trigger}
      title={deleteTitle(template.name, jurisdictionName)}
      description={DELETE_TEXT}
      cancelLabel={KEEP_IT}
      confirmLabel={DELETE_CONFIRM}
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

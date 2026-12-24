"use client";

import { Upload } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  boxesWithNoField,
  REPLACE_BUTTON,
  REPLACE_INPUT_NAME,
  SAVE_FIRST_CANCEL,
  SAVE_FIRST_CONFIRM,
  SAVE_FIRST_TEXT,
  SAVE_FIRST_TITLE,
  uploadedToast,
} from "@/lib/template-replace";
import { templateHref } from "@/lib/template-routes";
import { FILE_TOO_LARGE, refusalText } from "@/lib/template-upload";
import {
  type AdminTemplate,
  MAX_TEMPLATE_BYTES,
  uploadTemplate,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { useTemplateVersioning } from "@/providers/runtime-flags";

const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * "Upload a new file" in the header of a template's pages (DIAAT-563 T-3, S-6.10; prototype
 * lines 3608 to 3612): a new Word file for a template that exists. Each field keeps its settings
 * where the box tag matches (the API does that); a box the old file did not have has no field yet.
 *
 * - With unsaved edits the person is asked first, in a dialog, not `window.confirm` as the live
 *   editor did ("Save your changes first?"). Only on **Discard changes and upload** does the
 *   file picker open, so cancelling the picker loses nothing. The edits go when the editor
 *   reopens from the API's copy, as after a save.
 * - The file goes as the raw body (`uploadTemplate`, `application/octet-stream`), naming the
 *   `version` it was made from, so a change made meanwhile is a 409, never an overwrite (P-19).
 *   A refusal (too large, not a Word file, changed meanwhile) shows the API's words in a toast
 *   and leaves the editor as it was.
 * - While it runs the template is busy: the field list is locked (the provider's `busy`).
 * - After it the editor shows the API's copy. If it has boxes with no field, the first one is
 *   selected and focused on the Fields step (`boxFocus`), which this goes to if the person is on
 *   another step.
 */
export function ReplaceFileAction({ template }: { template: AdminTemplate }) {
  const router = useRouter();
  const pathname = usePathname();
  const { code, unsaved, busy, setBusy, applySaved, setBoxFocus } =
    useTemplates();
  const versioning = useTemplateVersioning();
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);

  // The dialog has no trigger of its own (the button also opens the picker straight away), so
  // Radix cannot return focus to it: do it once the dialog has closed.
  const wasAsking = useRef(false);
  useEffect(() => {
    if (wasAsking.current && !asking) button.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  function choose() {
    if (busy) return;
    if (unsaved) setAsking(true);
    else input.current?.click();
  }

  async function upload(file: File) {
    if (code === null || busy) return;
    if (file.size > MAX_TEMPLATE_BYTES) {
      toast.error(FILE_TOO_LARGE);
      return;
    }
    setBusy(true);
    try {
      const replaced = await uploadTemplate(code, file, {
        id: template.id,
        version: template.version,
      });
      toast.success(uploadedToast(replaced, { before: template, versioning }));
      const first = boxesWithNoField(replaced)[0];
      if (first) {
        setBoxFocus(first.key);
        if (/\/(preview|publish)\/?$/.test(pathname ?? "")) {
          router.push(templateHref(template.id, "fields"));
        }
      }
      applySaved(replaced);
    } catch (err) {
      toast.error(refusalText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="outline"
        aria-disabled={busy || undefined}
        onClick={choose}
      >
        <Upload className="mr-1.5 size-4" aria-hidden="true" />
        {REPLACE_BUTTON}
      </Button>
      <input
        ref={input}
        type="file"
        accept={`.docx,${DOCX_TYPE}`}
        aria-label={REPLACE_INPUT_NAME}
        tabIndex={-1}
        className="sr-only"
        data-testid="template-replace-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // So that choosing the same file again is a change.
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={SAVE_FIRST_TITLE}
        description={SAVE_FIRST_TEXT}
        cancelLabel={SAVE_FIRST_CANCEL}
        confirmLabel={SAVE_FIRST_CONFIRM}
        onConfirm={() => input.current?.click()}
      />
    </>
  );
}

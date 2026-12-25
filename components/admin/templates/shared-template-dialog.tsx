"use client";

import { Copy, FileText, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { message } from "@/lib/template-editing";
import { sharedSubLine, startedFromSharedToast } from "@/lib/template-list";
import { templateHref } from "@/lib/template-routes";
import {
  fetchSharedTemplates,
  type SharedTemplate,
  startFromSharedTemplate,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/**
 * "Start from a shared template" (DIAAT-336, DIAAT-563 T-2, S-6.6; prototype lines 3748 to
 * 3759): a dialog listing the templates another jurisdiction has shared, each with a Copy
 * button. A copy is a Draft of this jurisdiction's own; later changes to the original do
 * not reach it. On success the dialog closes, the new template's Fields page opens (which
 * takes focus on its heading) and a toast says where the copy came from.
 *
 * Follows the live behaviour (P-8): the API offers every shared template, this
 * jurisdiction's own included, so one of its own is marked "(this jurisdiction)"; a failed
 * copy reads the shared list again, since the template may no longer be shared.
 *
 * Radix returns focus to the trigger when the dialog closes with Escape or Cancel.
 */
export function SharedTemplateDialog({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Copy aria-hidden="true" />
          Start from a shared template
        </Button>
      </DialogTrigger>
      {/* Mounted only while open (Radix), so each opening reads the list again. */}
      <DialogContent>
        <SharedTemplateBody code={code} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function SharedTemplateBody({
  code,
  onDone,
}: {
  code: string;
  onDone: () => void;
}) {
  const router = useRouter();
  const { applySaved } = useTemplates();
  const [shared, setShared] = useState<SharedTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Which shared template is being copied: nothing else can be copied meanwhile.
  const [copying, setCopying] = useState<string | null>(null);
  // Bumped to read the list again after a copy fails.
  const [reads, setReads] = useState(0);
  const copyingRef = useRef(false);

  useEffect(() => {
    // `reads` is the cause of a new read.
    void reads;
    let cancelled = false;
    fetchSharedTemplates(code).then(
      (list) => {
        if (cancelled) return;
        setError(null);
        setShared(list);
      },
      (err) => {
        if (cancelled) return;
        setShared(null);
        setError(message(err));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [code, reads]);

  const copy = useCallback(
    async (template: SharedTemplate) => {
      if (copyingRef.current) return;
      copyingRef.current = true;
      setCopying(template.id);
      try {
        const added = await startFromSharedTemplate(code, template.id);
        applySaved(added);
        onDone();
        router.push(templateHref(added.id));
        toast.success(startedFromSharedToast(added, template, code));
      } catch (err) {
        toast.error(message(err));
        // It may no longer be shared: read the list again.
        setShared(null);
        setReads((n) => n + 1);
      } finally {
        copyingRef.current = false;
        setCopying(null);
      }
    },
    [applySaved, code, onDone, router]
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>Start from a shared template</DialogTitle>
        <DialogDescription>
          Copy a template another jurisdiction has shared. Your copy is a draft
          you can change. Theirs isn’t affected.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : shared === null ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading shared templates
          </p>
        ) : shared.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No jurisdiction shares a template yet. Upload a Word template
            instead.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {shared.map((template) => (
              <li
                key={template.id}
                className="flex items-center gap-3 rounded-md border p-3"
              >
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"
                >
                  <FileText className="size-4" />
                </span>
                <span className="min-w-0 grow">
                  <span className="block font-semibold">{template.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {sharedSubLine(template, code)}
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  // The visible word first, then what it copies (AC-X6).
                  aria-label={`Copy ${template.name}`}
                  // Not `disabled`: a copy in flight keeps its button in the tab order.
                  aria-disabled={copying !== null ? true : undefined}
                  onClick={() => {
                    if (copying === null) void copy(template);
                  }}
                >
                  {copying === template.id ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : null}
                  Copy
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
      </DialogFooter>
    </>
  );
}

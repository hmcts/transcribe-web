"use client";

import { History, Loader2 } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { who } from "@/components/admin/setting-history";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { AdminApiError } from "@/lib/admin-api";
import {
  fetchTemplateHistory,
  type HistoryVersion,
  restoreTemplate,
  settingName,
  valueText,
} from "@/lib/history-api";
import { goBackVersionText, versionStateOf } from "@/lib/template-versioning";
import { type AdminTemplate, TemplateRefusedError } from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { useTemplateVersioning } from "@/providers/runtime-flags";

/**
 * "History · {name}": every saved version of a template, in a right-hand drawer (DIAAT-563
 * T-13 groundwork, S-6.11, DIAAT-348; prototype lines 3613 to 3620). The live `SettingHistory`
 * section as a drawer, with the same calls (`fetchTemplateHistory`, `restoreTemplate`) and the
 * same rules, which are the API's and win over the prototype:
 *
 * - going back saves an earlier version's content again as a new version, under the same rules
 *   as a save; who sees it (stage, sign-off) stays as it is, and a refusal names what is missing;
 * - like a save it names the version edited (`template.version`), so a change made meanwhile is
 *   refused (409), never undone;
 * - it is not offered for the current version, nor for one that would change nothing
 *   (`content_as_now`), and not while the editor has unsaved edits (they would be replaced) or a
 *   save, a new file, a delete or another go-back is in flight;
 * - the list is read again when the template's `version` changes (a save, or going back), and the
 *   editor reopens from the API's copy (`applySaved`: the provider re-makes the working copy).
 *
 * Under `template_versioning` going back starts a draft version that goes through Draft, Test
 * and Live again (D32 provisional), and the confirm says so (unit 25: `goBackVersionText`); the
 * API's rule is unit 32's. Where no version rule applies (a template in Draft or Test with no
 * version in progress) it says what it always did.
 */

/** `d MMMM yyyy, HH:mm` in en-GB (prototype `when`); the raw text when it is not a date. */
export function versionWhen(savedAt: string): string {
  const at = new Date(savedAt);
  if (Number.isNaN(at.getTime())) return savedAt;
  const date = at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const time = at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${date}, ${time}`;
}

/** What judges get from going back: the live behaviour, said plainly (no version rule). */
export function goBackEffect(
  template: AdminTemplate,
  versioning: boolean
): string {
  // Under versioning the version goes through Draft, Test and Live again (D32): `goBackText`
  // says so where a version rule applies, and nothing here is true then.
  if (versioning) return "";
  return template.stage === "live"
    ? " Judges get it at once."
    : " Who can see this template stays as it is now.";
}

function failureOf(err: unknown): { message: string; problems: string[] } {
  return {
    message: err instanceof Error ? err.message : "Something went wrong",
    problems:
      err instanceof TemplateRefusedError || err instanceof AdminApiError
        ? err.problems
        : [],
  };
}

/** The sentence under "Go back to version {k}?" (the title names the version). */
export function goBackText(
  template: AdminTemplate,
  versioning: boolean,
  k: number
): string {
  const state = versionStateOf(template, versioning);
  if (state) return goBackVersionText(state, k);
  // A Live template under versioning whose API sent no version number: nothing true to add.
  const effect =
    versioning && template.stage === "live"
      ? ""
      : goBackEffect(template, false);
  return `This makes a new version with version ${k}’s settings.${effect}`;
}

/**
 * The header's **History** button and its drawer. In the frame, so the drawer stays open
 * while the step changes and reloads for a new version.
 */
export function HistoryAction({ template }: { template: AdminTemplate }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
      >
        <History className="mr-1.5 size-4" aria-hidden="true" />
        History
      </Button>
      <TemplateHistoryDrawer
        open={open}
        onClose={() => setOpen(false)}
        template={template}
        returnFocusRef={button}
      />
    </>
  );
}

export function TemplateHistoryDrawer({
  open,
  onClose,
  template,
  returnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  template: AdminTemplate;
  /** Where focus goes when the drawer closes (the History button). */
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = returnFocusRef?.current;
          if (target?.isConnected) target.focus();
        }}
      >
        <SheetHeader>
          <SheetTitle>History · {template.name}</SheetTitle>
          <SheetDescription>
            Every saved version, who changed it and what changed. Going back
            makes a new version. Nothing is lost.
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {open ? <HistoryList template={template} /> : null}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function HistoryList({ template }: { template: AdminTemplate }) {
  const { code, unsaved, busy, setBusy, applySaved } = useTemplates();
  const versioning = useTemplateVersioning();
  const id = template.id;
  const version = template.version;

  const [versions, setVersions] = useState<HistoryVersion[] | null>(null);
  const [failure, setFailure] = useState<{
    message: string;
    problems: string[];
  } | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [restoreFailure, setRestoreFailure] = useState<{
    message: string;
    problems: string[];
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // After going back the list is read again: focus moves to its newest version.
  const focusNewest = useRef(false);
  const newest = useRef<HTMLParagraphElement | null>(null);
  // The latest read: one answering after another was asked for must not replace it.
  const latest = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again for a new version or a retry only
  useEffect(() => {
    if (code === null) return;
    const asked = ++latest.current;
    // The old history's buttons would go back from a version no longer current.
    setVersions(null);
    setConfirming(null);
    setFailure(null);
    fetchTemplateHistory(code, id).then(
      (loaded) => {
        if (asked === latest.current) setVersions(loaded);
      },
      (err) => {
        if (asked !== latest.current) return;
        // An API from before DIAAT-348 has no history route.
        const tooOld = (err as { status?: number } | null)?.status === 404;
        setFailure(
          tooOld
            ? {
                message: "The history needs the latest version of the API.",
                problems: [],
              }
            : failureOf(err)
        );
      }
    );
  }, [code, id, version, reloadKey]);
  useEffect(
    () => () => {
      latest.current += 1;
    },
    []
  );
  useEffect(() => {
    if (versions && focusNewest.current) {
      focusNewest.current = false;
      newest.current?.focus();
    }
  }, [versions]);

  async function restore(number: number) {
    if (code === null) return;
    setRestoreFailure(null);
    setRestoring(true);
    setBusy(true);
    try {
      const restored = await restoreTemplate(code, id, number, version);
      toast.success(`${restored.name} is back to version ${number}.`);
      focusNewest.current = true;
      // The editor reopens from the API's copy (the provider re-makes the working copy).
      applySaved(restored);
    } catch (err) {
      // Stay open (ConfirmDialog): the reason, and what is missing, are in the dialog.
      setRestoreFailure(failureOf(err));
      throw err;
    } finally {
      setRestoring(false);
      setBusy(false);
    }
  }

  const locked = unsaved || busy || restoring;

  if (failure) {
    return (
      <div className="space-y-3">
        <Notice variant="red">
          <p>{failure.message}</p>
          {failure.problems.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {failure.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </Notice>
        <Button
          type="button"
          variant="outline"
          onClick={() => setReloadKey((n) => n + 1)}
        >
          Try again
        </Button>
      </div>
    );
  }
  if (versions === null) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        Loading the history
      </p>
    );
  }
  if (versions.length === 0) {
    return (
      <p className="text-sm">
        Nothing has been saved here since the history began.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {unsaved ? (
        <Notice variant="amber">
          Save or discard your changes before going back to an earlier version.
          Going back would replace them.
        </Notice>
      ) : null}
      <ol aria-label="Versions" className="m-0 list-none p-0">
        {versions.map((v, index) => (
          <li
            key={v.number}
            className="space-y-1 border-t border-[color:var(--bn-border,hsl(var(--border)))] py-3 text-sm first:border-t-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                ref={index === 0 ? newest : undefined}
                tabIndex={index === 0 ? -1 : undefined}
                className="font-semibold outline-none"
              >
                Version {v.number}
                {index === 0 ? " (current)" : ""}
              </p>
              {index > 0 && !v.content_as_now ? (
                <ConfirmDialog
                  open={confirming === v.number}
                  onOpenChange={(next) => {
                    setConfirming(next ? v.number : null);
                    if (!next) setRestoreFailure(null);
                  }}
                  title={`Go back to version ${v.number}?`}
                  description={goBackText(template, versioning, v.number)}
                  confirmLabel={`Confirm: go back to version ${v.number}`}
                  onConfirm={() => restore(v.number)}
                  trigger={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={locked}
                    >
                      Go back to version {v.number}
                    </Button>
                  }
                >
                  {restoreFailure ? (
                    <Notice variant="red">
                      <p>{restoreFailure.message}</p>
                      {restoreFailure.problems.length > 0 ? (
                        <ul className="mt-1 list-disc pl-5">
                          {restoreFailure.problems.map((problem) => (
                            <li key={problem}>{problem}</li>
                          ))}
                        </ul>
                      ) : null}
                    </Notice>
                  ) : null}
                </ConfirmDialog>
              ) : null}
            </div>
            <p className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
              {versionWhen(v.saved_at)} · {who(v)}
            </p>
            {v.restored_from !== null ? (
              <p>Put back version {v.restored_from}.</p>
            ) : null}
            {v.first ? (
              <p className="text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
                The history starts here, with the template as it was then.
              </p>
            ) : v.changes.length === 0 ? (
              <p className="text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
                Nothing changed.
              </p>
            ) : (
              <ul className="list-disc space-y-0.5 pl-5">
                {v.changes.map((change) => (
                  <li key={change.setting}>
                    <span className="font-medium">
                      {settingName(change.setting)}
                    </span>
                    : was {valueText(change.before)}, now{" "}
                    {valueText(change.after)}
                  </li>
                ))}
              </ul>
            )}
            {index > 0 && v.content_as_now ? (
              <p className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                Going back to it would change nothing.
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

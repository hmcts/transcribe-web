"use client";

import { Loader2 } from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
import { describeRefusal } from "@/lib/access/refusal-messages";
import type { AdminJurisdiction } from "@/lib/admin-jurisdictions-api";
import {
  fetchJurisdictionHistory,
  type HistoryVersion,
  restoreJurisdiction,
  settingName,
  valueText,
} from "@/lib/history-api";
import { toast } from "@/lib/toast";

/**
 * "History · {CODE}": every saved change to a jurisdiction's settings, in a right-hand drawer
 * (M-6, S-6.12, DIAAT-348; P:4218-4233). The live `SettingHistory` section, as a drawer: the same
 * calls (`fetchJurisdictionHistory`, `restoreJurisdiction`) and the same rules.
 *
 * Going back saves an earlier version's settings again as a new version. It does not change who
 * sees the jurisdiction, its stage, whether it is on, or its sign-off (the live rule,
 * `setting_history.RESTORED`; the prototype's "it may need sign-off again" is not true and is not
 * said). Like a save it names the version edited, so a change made meanwhile is refused.
 *
 * Going back is not offered for the current version, nor for one that would change nothing
 * (`content_as_now`), and not while the form has unsaved edits (they would be replaced).
 */

function when(savedAt: string): string {
  const at = new Date(savedAt);
  return Number.isNaN(at.getTime())
    ? savedAt
    : at.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function who(version: HistoryVersion): string {
  if (!version.saved_by) return "not recorded (changed outside the admin area)";
  return version.saved_by.name || version.saved_by.email;
}

export interface JurisdictionHistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  jurisdiction: AdminJurisdiction;
  /** The version the form was opened from: going back names it, and the list is read again when it changes. */
  version: string;
  /** What each screen wording key is for, to name a changed setting. */
  wordingKeys: Record<string, string>;
  /** Edits not saved yet: going back would replace them. */
  unsaved: boolean;
  /** A save is under way. */
  busy: boolean;
  /** Called with the API's copy after going back, so the page reopens its form from it. */
  onRestored: (restored: AdminJurisdiction, number: number) => void;
  /** Where focus goes when the drawer closes (the History button). */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export function JurisdictionHistoryDrawer({
  open,
  onClose,
  jurisdiction,
  version,
  wordingKeys,
  unsaved,
  busy,
  onRestored,
  returnFocusRef,
}: JurisdictionHistoryDrawerProps) {
  const code = jurisdiction.code;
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
          <SheetTitle>History · {code}</SheetTitle>
          <SheetDescription>
            Every saved change to {jurisdiction.name}’s settings. Going back
            makes a new version. Administrators are listed separately.
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {open ? (
            <HistoryList
              code={code}
              version={version}
              wordingKeys={wordingKeys}
              unsaved={unsaved}
              busy={busy}
              onRestored={onRestored}
            />
          ) : null}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function HistoryList({
  code,
  version,
  wordingKeys,
  unsaved,
  busy,
  onRestored,
}: {
  code: string;
  version: string;
  wordingKeys: Record<string, string>;
  unsaved: boolean;
  busy: boolean;
  onRestored: (restored: AdminJurisdiction, number: number) => void;
}) {
  const [versions, setVersions] = useState<HistoryVersion[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  // The latest read: one answering after another was asked for must not replace it.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const asked = ++latest.current;
    setVersions(null);
    setFailure(null);
    try {
      const loaded = await fetchJurisdictionHistory(code);
      if (asked === latest.current) setVersions(loaded);
    } catch (err) {
      if (asked !== latest.current) return;
      // An API from before DIAAT-348 has no history route.
      const tooOld = (err as { status?: number } | null)?.status === 404;
      setFailure(
        tooOld
          ? "The history needs the latest version of the API."
          : describeRefusal(err)
      );
    }
  }, [code]);

  // Read again when the version changes (a save, or going back).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the trigger
  useEffect(() => {
    void load();
  }, [load, version]);
  useEffect(
    () => () => {
      latest.current += 1;
    },
    []
  );

  async function restore(number: number) {
    setRestoreError(null);
    try {
      const restored = await restoreJurisdiction(code, number, version);
      toast.success(`${code} is back to version ${number}.`);
      onRestored(restored, number);
    } catch (err) {
      const text = describeRefusal(err, { savingJurisdiction: true });
      setRestoreError(text);
      toast.error(text);
      // Stay open (ConfirmDialog): the reason is in the dialog.
      throw err;
    }
  }

  if (failure) {
    return (
      <div className="space-y-3">
        <Notice variant="red">{failure}</Notice>
        <Button type="button" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }
  if (versions === null) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm">
        <Loader2
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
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
        </Notice>
      ) : null}
      <ol aria-label="Versions" className="m-0 list-none p-0">
        {versions.map((v, index) => (
          <li
            key={v.number}
            className="space-y-1 border-t border-[color:var(--bn-border,hsl(var(--border)))] py-3 text-sm first:border-t-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                Version {v.number}
                {index === 0 ? " (current)" : ""}
              </p>
              {index > 0 && !v.content_as_now ? (
                <ConfirmDialog
                  open={confirming === v.number}
                  onOpenChange={(next) => {
                    setConfirming(next ? v.number : null);
                    if (!next) setRestoreError(null);
                  }}
                  title={`Go back to version ${v.number}?`}
                  description={`This makes a new version of ${code} with version ${v.number}’s settings. Who can see it, whether it is on and its sign-off stay as they are now.`}
                  confirmLabel={`Go back to version ${v.number}`}
                  onConfirm={() => restore(v.number)}
                  trigger={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={unsaved || busy}
                    >
                      Go back to this{" "}
                      <span className="sr-only">version {v.number}</span>
                    </Button>
                  }
                >
                  {restoreError ? (
                    <Notice variant="red">{restoreError}</Notice>
                  ) : null}
                </ConfirmDialog>
              ) : null}
            </div>
            <p className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
              {when(v.saved_at)} · {who(v)}
            </p>
            {v.restored_from !== null ? (
              <p>Went back to version {v.restored_from}.</p>
            ) : null}
            {v.first ? (
              <p className="text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
                The history starts here, with the settings as they were then.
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
                      {settingName(change.setting, wordingKeys)}
                    </span>
                    : was {valueText(change.before)}, now{" "}
                    {valueText(change.after)}
                  </li>
                ))}
              </ul>
            )}
            {index > 0 && v.content_as_now ? (
              <p className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                Same settings as now.
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

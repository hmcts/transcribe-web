"use client";

import { BookmarkPlus, History } from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  isStaleRefusal,
  RestoreDialog,
  type RestoreFailure,
  restoreFailureOf,
  restoreUnsavedFailure,
  staleRefusalText,
} from "@/components/workspace/decision/restore-dialog";
import { useDecisionState } from "@/components/workspace/decision/use-decision-state";
import { useDecisionAnswers } from "@/components/workspace/dictation/dictation-context";
import {
  createVersion,
  listVersions,
  restoreVersion,
} from "@/lib/decision/api";
import { useDecisionAutosave } from "@/lib/decision/autosave-context";
import { DecisionError } from "@/lib/decision/errors";
import { formatWhen } from "@/lib/decision/format-when";
import type {
  DecisionDocument,
  DecisionVersionSummary,
} from "@/lib/decision/types";
import { toast } from "@/lib/toast";

// DIAAT-543 AC 5.1.2, S-5.4 (P:2899-2919): the Versions button, its right-hand drawer, and Restore.
//
// - The drawer is a Radix sheet: focus is trapped, Escape closes it, and focus goes back to the
//   Versions button. The Restore dialog is a second modal on top of it, so Escape closes only the
//   dialog and "Back to versions" leaves the list where it was.
// - The list is read each time the drawer opens, newest first, 50 at a time (`decision-7`), with
//   "Show earlier versions" for the rest. "(current)", "Issued", View and Restore are text, never
//   colour alone.
// - View closes the drawer and puts `?version=n` in the address (`decision-tab.tsx`). Restore (never on
//   the current version, never when the decision is issued) puts back the version's text and answers (DIAAT-543 AC 5.1.3).
// - Nothing judge-written is sent to a log or to telemetry: the list holds the API's plain-words lines
//   (labels and counts, `decision-7`), and the toast holds a version number and a count.
//
// TODO(content): the intro, the empty text and the error sentences are the spec's or plain stand-ins;
// the content area owns the final wording (D21, D24).

/** The first sentence of the drawer; "when issued" adds the second. */
// Versions (agreed 2026-12-31): saving never makes one. The judge makes one with "Create version";
// issuing makes one, and so does reopening an issued decision and restoring an older version. The
// newest, "(current)", is the one being worked on until the judge creates a version.
export const VERSIONS_INTRO =
  "The versions you created, and each one issued. Restoring an older one makes a new version, so nothing is lost.";
export const CREATE_VERSION_LABEL = "Create version";
export const CREATE_VERSION_FAILED =
  "The version couldn’t be created. Try again.";
export const CREATE_VERSION_UNSAVED =
  "Your latest changes couldn’t be saved, so no version was created. Try again.";

/** The toast after "Create version": the number, or that nothing had changed since it. */
export function createdToast(number: number, created: boolean): string {
  return created
    ? `Created version ${number}.`
    : `Nothing has changed since version ${number}.`;
}
export const VERSIONS_ISSUED_SENTENCE = " The issued version can’t be changed.";
export const NO_VERSIONS_TEXT =
  "No versions yet. The first one is made when the decision is first saved.";
export const LIST_FAILED_TEXT = "The versions couldn't be loaded.";
export const EARLIER_FAILED_TEXT = "Earlier versions couldn't be loaded.";

export function versionsTitle(caseReference: string | null): string {
  return caseReference ? `Versions · ${caseReference}` : "Versions";
}

/** The toast after a restore: the new number, and how many boxes could not be put back. */
export function restoredToast(
  from: number,
  to: number | null,
  notRestored: number
): string {
  const saved = to === null ? "" : ` Saved as version ${to}.`;
  const base = `Restored version ${from}.${saved}`;
  if (notRestored <= 0) return base;
  return notRestored === 1
    ? `${base} 1 box wasn't restored. ${to === null ? "The version" : `Version ${to}`} names it.`
    : `${base} ${notRestored} boxes weren't restored. ${to === null ? "The version" : `Version ${to}`} names them.`;
}

/** The version's lines that say a box was left out (`Not restored: “<label>” ...`, `decision-7`). */
export function notRestoredCount(summary: readonly string[]): number {
  return summary.filter((line) => line.startsWith("Not restored")).length;
}

type ListPhase = "loading" | "ready" | "error";

interface VersionList {
  phase: ListPhase;
  versions: DecisionVersionSummary[];
  nextBefore: number | null;
  /** Nothing is stored yet (404 `no_decision`): an empty list, not a failure. */
  none: boolean;
  more: "idle" | "loading" | "error";
  /** The index of the first row the last "Show earlier versions" added; null otherwise. */
  addedAt: number | null;
  reload: () => void;
  loadMore: () => void;
}

function useVersionList(
  hearingId: string,
  open: boolean,
  reloadKey: number
): VersionList {
  const [phase, setPhase] = useState<ListPhase>("loading");
  const [versions, setVersions] = useState<DecisionVersionSummary[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [none, setNone] = useState(false);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  const [addedAt, setAddedAt] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  const loadingMore = useRef(false);
  const state = useRef({ versions, nextBefore });
  state.current = { versions, nextBefore };

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when opened, after a refusal and on Try again
  useEffect(() => {
    if (!open) {
      latest.current += 1;
      return;
    }
    const asked = ++latest.current;
    loadingMore.current = false;
    // The old rows' buttons would act on a list that may have changed.
    setPhase("loading");
    setVersions([]);
    setNextBefore(null);
    setNone(false);
    setMore("idle");
    setAddedAt(null);
    listVersions(hearingId).then(
      (page) => {
        if (asked !== latest.current) return;
        setVersions(page.versions);
        setNextBefore(page.nextBefore);
        setPhase("ready");
      },
      (caught) => {
        if (asked !== latest.current) return;
        if (caught instanceof DecisionError && caught.code === "no_decision") {
          setNone(true);
          setPhase("ready");
          return;
        }
        setPhase("error");
      }
    );
  }, [hearingId, open, reloadKey, attempt]);

  const loadMore = useCallback(() => {
    const { nextBefore: before, versions: held } = state.current;
    if (before === null || loadingMore.current) return;
    loadingMore.current = true;
    const asked = latest.current;
    setMore("loading");
    listVersions(hearingId, { before }).then(
      (page) => {
        loadingMore.current = false;
        if (asked !== latest.current) return;
        setAddedAt(held.length);
        setVersions([...held, ...page.versions]);
        setNextBefore(page.nextBefore);
        setMore("idle");
      },
      () => {
        loadingMore.current = false;
        if (asked !== latest.current) return;
        setMore("error");
      }
    );
  }, [hearingId]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return {
    phase,
    versions,
    nextBefore,
    none,
    more,
    addedAt,
    reload,
    loadMore,
  };
}

function Row({
  item,
  issued,
  focusRef,
  onView,
  onRestore,
}: {
  item: DecisionVersionSummary;
  /** The decision is issued: no Restore anywhere. */
  issued: boolean;
  /** Set on the first row a "Show earlier versions" added, so focus can move to it. */
  focusRef?: RefObject<HTMLLIElement | null>;
  onView: (number: number) => void;
  onRestore: (number: number) => void;
}) {
  // The space is text outside the hidden span: a name built from inline parts keeps it that way
  // ("View version 3", not "Viewversion 3"); the visible word comes first (AC-X6).
  const name = (
    <>
      {" "}
      <span className="sr-only">version {item.number}</span>
    </>
  );
  return (
    <li
      ref={focusRef}
      tabIndex={focusRef ? -1 : undefined}
      data-version={item.number}
      className="border-t py-3 first:border-t-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="flex flex-wrap items-center gap-1.5 font-semibold">
          <span>
            Version {item.number}
            {item.current ? " (current)" : ""}
          </span>
          {item.locked ? <Badge variant="green">Issued</Badge> : null}
        </b>
        {item.current ? null : (
          <span className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onView(item.number)}
            >
              View
              {name}
            </Button>
            {issued ? null : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-restore-version={item.number}
                onClick={() => onRestore(item.number)}
              >
                Restore
                {name}
              </Button>
            )}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {formatWhen(item.created_at)} · {item.who}
      </p>
      {item.summary.length > 0 ? (
        <ul className="mt-1.5 list-disc pl-[18px] text-sm text-muted-foreground">
          {item.summary.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Rows({
  list,
  issued,
  onView,
  onRestore,
}: {
  list: VersionList;
  issued: boolean;
  onView: (number: number) => void;
  onRestore: (number: number) => void;
}) {
  const added = useRef<HTMLLIElement | null>(null);
  const { addedAt, more } = list;
  // After "Show earlier versions" the button may still be there or may have gone: either way focus
  // moves to the first row it added, so a keyboard user is where the new text starts.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when a page was added
  useEffect(() => {
    if (addedAt !== null && more === "idle") added.current?.focus();
  }, [addedAt]);

  if (list.phase === "loading") {
    return (
      <div
        role="status"
        aria-busy="true"
        data-slot="decision-versions-loading"
        className="py-6 text-center text-sm text-muted-foreground"
      >
        Loading versions…
      </div>
    );
  }
  if (list.phase === "error") {
    return (
      <Notice
        variant="red"
        data-slot="decision-versions-failed"
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={list.reload}
          >
            Try again
          </Button>
        }
      >
        {LIST_FAILED_TEXT}
      </Notice>
    );
  }
  if (list.versions.length === 0) {
    return (
      <p
        className="text-sm text-muted-foreground"
        data-slot="decision-versions-none"
      >
        {NO_VERSIONS_TEXT}
      </p>
    );
  }
  return (
    <>
      <ol className="m-0 list-none p-0" data-slot="decision-versions-list">
        {list.versions.map((item, index) => (
          <Row
            key={item.number}
            item={item}
            issued={issued}
            focusRef={index === addedAt ? added : undefined}
            onView={onView}
            onRestore={onRestore}
          />
        ))}
      </ol>
      {list.nextBefore !== null ? (
        <div className="mt-3 flex flex-col items-start gap-2">
          {list.more === "error" ? (
            <Notice variant="red" data-slot="decision-versions-more-failed">
              {EARLIER_FAILED_TEXT}
            </Notice>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={list.more === "loading" || undefined}
            onClick={() => {
              if (list.more !== "loading") list.loadMore();
            }}
          >
            {list.more === "loading"
              ? "Loading earlier versions…"
              : list.more === "error"
                ? "Try again"
                : "Show earlier versions"}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/**
 * The toolbar's Versions button with its drawer and the Restore dialog. `document` is the current
 * decision: its `version` is what a restore sends (the concurrency token) and its `state` says whether
 * it is issued. `buttonRef` is the button, so the page can send focus back to it.
 */
export function VersionsControl({
  hearingId,
  caseReference,
  document: current,
  latestDocument,
  buttonRef,
  onView,
  onRestored,
  onChanged,
}: {
  hearingId: string;
  /** The hearing's one stored case reference (D41), for the drawer's title. */
  caseReference: string | null;
  document: DecisionDocument;
  /**
   * The decision as the page holds it this moment, which a save that has just answered has changed
   * before the next render: the version a restore sends is read from it after the words are saved.
   */
  latestDocument?: () => DecisionDocument | null;
  buttonRef: RefObject<HTMLButtonElement | null>;
  /** View: the drawer has closed; the page shows this version read only. */
  onView: (number: number) => void;
  /** The new current decision a restore made, and the Details answers it put back (DIAAT-543 AC 5.1.3). */
  onRestored: (
    document: DecisionDocument,
    restoredAnswers: Record<string, unknown>
  ) => void | Promise<void>;
  /** The decision as it is now, from a refusal that says it changed. */
  onChanged: (document: DecisionDocument) => void;
}) {
  const [open, setOpen] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RestoreFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const busyRef = useRef(false);
  const restored = useRef(false);
  const lastRestoring = useRef<number | null>(null);
  const noticeRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const alive = useRef(true);
  const autosave = useDecisionAutosave();
  const decisionState = useDecisionState();
  const detailsAnswers = useDecisionAnswers();
  const flushDetails = detailsAnswers?.flush;
  const holdDetails = detailsAnswers?.holdSaves;
  const latest = useRef({
    current,
    onRestored,
    onChanged,
    latestDocument,
    flushDetails,
    holdDetails,
  });
  latest.current = {
    current,
    onRestored,
    onChanged,
    latestDocument,
    flushDetails,
    holdDetails,
  };
  const issued = current.state === "issued";

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const list = useVersionList(hearingId, open, reloadKey);

  const focusButton = () => {
    const target = buttonRef.current;
    if (target?.isConnected) target.focus();
  };

  const openDrawer = () => {
    restored.current = false;
    setNotice(null);
    setOpen(true);
  };

  const view = (number: number) => {
    setOpen(false);
    onView(number);
  };

  const askRestore = (number: number) => {
    lastRestoring.current = number;
    setFailure(null);
    setRestoring(number);
  };

  const closeDialog = () => {
    setRestoring(null);
    setFailure(null);
  };

  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const create = async () => {
    if (creatingRef.current || busyRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    try {
      // What is typed or answered but not saved yet goes into the version: it is saved first.
      if (autosave && !(await autosave.flush())) {
        toast.error(CREATE_VERSION_UNSAVED);
        return;
      }
      const flushDetails = latest.current.flushDetails;
      if (flushDetails && !(await flushDetails())) {
        toast.error(CREATE_VERSION_UNSAVED);
        return;
      }
      // Saves typed meanwhile wait until the page holds the answer, so each lands after the version is
      // kept (in the next one), never in it while it is being kept. The workspace's hold: a Decision tab
      // opened again while this is out waits for it too.
      const hold =
        decisionState?.holdSaves ??
        autosave?.hold ??
        (<T,>(operation: () => Promise<T>) => operation());
      const answer: { made?: Awaited<ReturnType<typeof createVersion>> } = {};
      await hold(async () => {
        const made = await createVersion(hearingId);
        answer.made = made;
        // The workspace's decision outlives this button (the judge may have left the tab): always taken.
        latest.current.onChanged(made.document);
        return made.document;
      });
      const made = answer.made;
      if (!alive.current || !made) return;
      // A drawer opened while the request was out read the list from before it: read it again.
      if (made.created) setReloadKey((n) => n + 1);
      toast.success(createdToast(made.number, made.created));
    } catch {
      if (alive.current) toast.error(CREATE_VERSION_FAILED);
    } finally {
      creatingRef.current = false;
      if (alive.current) setCreating(false);
    }
  };

  const restore = async () => {
    const number = restoring;
    // Never while a version is being created: the version must be the decision as it was asked for.
    if (number === null || busyRef.current || creatingRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      // Words typed in the last 2 s are saved first (S-5.4, D10): a restore made against the version
      // they are about to make stale would be refused, or would put the old text over them.
      if (autosave && !(await autosave.flush())) {
        if (alive.current) setFailure(restoreUnsavedFailure(number));
        return;
      }
      // So are Details' answers (DIAAT-543 AC 5.1.3): the restore compares the stored answers with
      // the version's, and an answer still waiting on the page would be saved over the restored one.
      const flushDetails = latest.current.flushDetails;
      if (flushDetails && !(await flushDetails())) {
        if (alive.current) setFailure(restoreUnsavedFailure(number));
        return;
      }
      const held = latest.current.latestDocument?.() ?? latest.current.current;
      // Details' saves are held from the request until the page holds the restored answers: a save
      // in between would be measured against answers the restore has just replaced.
      const hold =
        latest.current.holdDetails ??
        (<T,>(operation: () => Promise<T>) => operation());
      await hold(async () => {
        const made = await restoreVersion(hearingId, number, held.version);
        restored.current = true;
        setRestoring(null);
        setOpen(false);
        // Awaited inside the hold: Details' saves stay held until the page holds the restored answers.
        await latest.current.onRestored(made.document, made.restoredAnswers);
        return made;
      });
      focusButton();
      // The new version's number, and how many boxes and answers were not restored (its own summary
      // lines), are read from the first page of the list: the document's `version` is the save
      // counter, not a version number. If that read fails the toast leaves both out; the version's
      // line still names them.
      let saved: number | null = null;
      let skipped = 0;
      try {
        const page = await listVersions(hearingId, { limit: 5 });
        const made = page.versions.find((item) => item.current);
        saved = made ? made.number : null;
        skipped = made ? notRestoredCount(made.summary) : 0;
      } catch {
        skipped = 0;
      }
      toast.success(restoredToast(number, saved, skipped));
    } catch (caught) {
      if (!alive.current) return;
      if (isStaleRefusal(caught)) {
        if (caught.document) latest.current.onChanged(caught.document);
        setNotice(staleRefusalText(caught, number));
        setRestoring(null);
        setFailure(null);
        setReloadKey((n) => n + 1);
      } else {
        setFailure(restoreFailureOf(caught, number));
      }
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  };

  return (
    <>
      {issued ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={creating}
          onClick={() => void create()}
        >
          <BookmarkPlus aria-hidden="true" />
          {CREATE_VERSION_LABEL}
        </Button>
      )}
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        size="sm"
        aria-haspopup="dialog"
        onClick={openDrawer}
      >
        <History aria-hidden="true" />
        Versions
      </Button>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) setOpen(false);
        }}
      >
        <SheetContent
          ref={contentRef}
          side="right"
          data-slot="decision-versions-drawer"
          onCloseAutoFocus={(event) => {
            // A view or a restore goes on to the page: the button is where focus belongs either way.
            event.preventDefault();
            focusButton();
          }}
        >
          <SheetHeader>
            <SheetTitle>{versionsTitle(caseReference)}</SheetTitle>
            <SheetDescription>
              {VERSIONS_INTRO}
              {issued ? VERSIONS_ISSUED_SENTENCE : ""}
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            {notice ? (
              <Notice
                ref={noticeRef}
                variant="red"
                tabIndex={-1}
                data-slot="decision-versions-notice"
                className="mb-3"
              >
                {notice}
              </Notice>
            ) : null}
            <Rows
              list={list}
              issued={issued}
              onView={view}
              onRestore={askRestore}
            />
          </SheetBody>
        </SheetContent>
      </Sheet>
      <RestoreDialog
        number={restoring}
        busy={busy}
        failure={failure}
        onBack={closeDialog}
        onRestore={() => void restore()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (restored.current) {
            focusButton();
            return;
          }
          // Back to versions (or a stale list): the Restore button the person pressed, else the notice.
          const number = lastRestoring.current;
          const row = contentRef.current?.querySelector<HTMLElement>(
            `[data-restore-version="${number}"]`
          );
          (row ?? noticeRef.current ?? contentRef.current)?.focus();
        }}
      />
    </>
  );
}

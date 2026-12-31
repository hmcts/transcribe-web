"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Notice } from "@/components/ui/notice";
import { AddAnswerHost } from "@/components/workspace/decision/add-answer-dialog";
import { ConflictNotice } from "@/components/workspace/decision/conflict-notice";
import { DecisionRail } from "@/components/workspace/decision/decision-rail";
import {
  DecisionCouldNotLoad,
  DecisionLoading,
  DecisionNotAvailable,
  DecisionRefreshFailed,
} from "@/components/workspace/decision/decision-states";
import {
  DecisionToolbar,
  type ToolbarActions,
} from "@/components/workspace/decision/decision-toolbar";
import {
  type BlockExtras,
  DocumentView,
} from "@/components/workspace/decision/document-view";
import { NoTemplate } from "@/components/workspace/decision/no-template";
import {
  DECISION_HEADING_ID,
  QuoteList,
} from "@/components/workspace/decision/quote-list";
import { useShowAnswers } from "@/components/workspace/decision/show-answers-toggle";
import { SourceChangedNotice } from "@/components/workspace/decision/source-changed-notice";
import { SourceLabel } from "@/components/workspace/decision/source-label";
import {
  NotLinkedNote,
  StatusActions,
} from "@/components/workspace/decision/status-actions";
import { useDecisionState } from "@/components/workspace/decision/use-decision-state";
import {
  VersionBanner,
  VersionCouldNotLoad,
  VersionLoading,
} from "@/components/workspace/decision/version-banner";
import { VersionsControl } from "@/components/workspace/decision/versions-drawer";
import {
  useDecisionAnswers,
  useDecisionInputs,
  useDictationContext,
  useWorkSaved,
} from "@/components/workspace/dictation/dictation-context";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { AutosaveProvider } from "@/lib/decision/autosave-context";
import type { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument, DecisionSource } from "@/lib/decision/types";
import { type UseAutosave, useAutosave } from "@/lib/decision/use-autosave";
import { useDecision } from "@/lib/decision/use-decision";
import {
  parseVersionParam,
  useVersionView,
} from "@/lib/decision/use-version-view";
import { getHearingWorkspace } from "@/lib/hearing-workspace-api";
import type { DraftFormData } from "@/lib/record-draft";
import { ROUTES } from "@/lib/routes";
import { toast } from "@/lib/toast";

/** A late restore's stored answers could not be read for Details (TODO(content): provisional wording). */
export const RESTORED_ANSWERS_NOT_SHOWN =
  "The answers in Details couldn't be brought up to date after the restore. Reload the page to see them.";

import type { WorkspaceSubject } from "@/lib/workspace/tabs";

// DIAAT-539, DIAAT-538: the Decision tab. The toolbar, the document drawn from the layout
// nodes, the rail's place, and every state. Editing in place is `editable-block.tsx` (`decision-16`);
// saving it, status and quotes are the units after it. Versions (`decision-18`): the toolbar's
// button and drawer, and `?version=n`, which shows that version read only under a banner.
//
// Where the document comes from:
//  - a hearing with its own id: the stored decision, or the one its own answers make (`GET`);
//  - `/hearing/current`: no stored decision can exist there, so the preview of what the dictation
//    holds (`POST /preview`, debounced), and no Versions, status actions or quotes (2.0.4 item 6).
// The tab is mounted only while it is selected, so no request is made from Notes or Details.

/** The ISSUED notice (P:2878), above the document; `decision-14` adds the button. */
const ISSUED_NOTICE =
  "This decision has been issued. To change it, make a new version. The issued one is kept.";

/** The 404 and 409 refusals that mean "the template this hearing was started with is gone". */
const TEMPLATE_GONE = new Set([
  "template_not_available",
  "template_file_missing",
]);

/** The margin label of every whole-box block (`decision-12`); a later unit's extras are added to it. */
function withSourceLabel(more?: BlockExtras): BlockExtras {
  return (block) => {
    const extra = more?.(block);
    return {
      ...extra,
      source:
        extra?.source ??
        ((id: string) => <SourceLabel block={block} id={id} />),
    };
  };
}

/**
 * The quotes of a box (`decision-20`, DIAAT-545): the list of their time buttons and Remove, after the
 * box's textbox and never inside it (DA-18). Only a box with quotes has one.
 */
function withQuotes(
  more: BlockExtras,
  {
    hearingId,
    document: doc,
    removable,
    apply,
  }: {
    hearingId: string;
    document: DecisionDocument;
    removable: boolean;
    apply: (document: DecisionDocument) => void;
  }
): BlockExtras {
  return (block) => {
    const extra = more(block);
    const own = doc.quotes.filter((quote) => quote.section_tag === block.tag);
    if (own.length === 0) return extra;
    return {
      ...extra,
      chip: (
        <>
          <QuoteList
            hearingId={hearingId}
            tag={block.tag}
            label={block.label}
            quotes={own}
            allQuotes={doc.quotes}
            removable={removable}
            apply={apply}
          />
          {extra?.chip}
        </>
      ),
    };
  };
}

/**
 * The autosave's part of a block (`decision-17`): the conflict notice after the textbox, and the key
 * that draws the server's words again after "Use the latest". The rest is the caller's.
 */
function withAutosave(
  autosave: UseAutosave,
  more: BlockExtras,
  doc: DecisionDocument
): BlockExtras {
  return (block) => {
    const extra = more(block);
    const conflict = autosave.conflicts[block.tag];
    const redrawKey = autosave.redraw[block.tag];
    // DA-11: the box's sources changed after the judge's edit. Not while a conflict is open on the
    // box (that choice comes first), and not where nothing can be saved (issued).
    const sourceChanged =
      block.source_changed &&
      !conflict &&
      doc.state !== "issued" &&
      doc.view === undefined;
    const notices = (
      <>
        {conflict ? (
          <ConflictNotice
            label={block.label}
            onKeepMine={() => void autosave.keepMine(block.tag)}
            onUseLatest={() => void autosave.takeLatest(block.tag)}
          />
        ) : null}
        {sourceChanged ? (
          <SourceChangedNotice
            label={block.label}
            status={autosave.resets[block.tag]}
            onUseFilledIn={async () => {
              const done = await autosave.resetEdit(block.tag);
              if (done) {
                toast.success(
                  `“${block.label}” now follows the filled-in text.`
                );
              }
              return done;
            }}
          />
        ) : null}
      </>
    );
    return {
      ...extra,
      redrawKey,
      chip:
        conflict || sourceChanged ? (
          <>
            {extra?.chip}
            {notices}
          </>
        ) : (
          extra?.chip
        ),
    };
  };
}

export function DecisionTab({
  subject,
  toolbarActions,
  blockExtras,
  rail,
  showErrorSummary,
  errorSummaryFocusKey,
  onBlockParagraphs,
  onBlockServerValueChange,
}: {
  subject: WorkspaceSubject;
  /** What later units put in the toolbar (see `ToolbarActions`). */
  toolbarActions?: ToolbarActions;
  /** What later units put beside a block (the margin label, a gap's chip). */
  blockExtras?: BlockExtras;
  /** What later units put in the rail. */
  rail?: React.ReactNode;
  /** The judge pressed Mark as ready while gaps remained (the workspace's decision state sets it; a caller may override). */
  showErrorSummary?: boolean;
  errorSummaryFocusKey?: unknown;
  /** A block's paragraphs while the judge edits (also told to the caller; the tab saves them itself). */
  onBlockParagraphs?: (tag: string, paragraphs: string[]) => void;
  /** The server's words for a block changed under a local edit (`decision-17`). */
  onBlockServerValueChange?: (tag: string, paragraphs: string[]) => void;
}) {
  const workspace = useWorkspace();
  const dictation = useDecisionInputs();
  const hearingId = workspace?.hearingId ?? "current";
  const record = workspace?.record ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const copySource = dictation
    ? { transcript: dictation.transcript, notesHtml: dictation.notesHtml }
    : null;

  // A hearing with no template saved, and the one its Details shows (see `NoTemplate`).
  const shownTemplate = useDictationContext()?.answers?.template ?? null;
  const saveTemplate = workspace?.saveTemplate;
  const offer =
    shownTemplate && saveTemplate
      ? {
          name: shownTemplate.name,
          onUse: async () => {
            await saveTemplate(
              shownTemplate.id,
              shownTemplate.revision ?? null
            );
            // The button goes with the notice: focus stays in the tab, on its heading.
            document.getElementById(DECISION_HEADING_ID)?.focus();
          },
        }
      : null;

  // The source: a hearing's own, the dictation's inputs, or none (nothing is asked yet or here).
  const source: DecisionSource | null = (() => {
    if (subject === "current") {
      return dictation?.phase === "ready" && dictation.inputs
        ? { kind: "draft" as const, inputs: dictation.inputs }
        : null;
    }
    return subject === "hearing" && record?.template
      ? { kind: "hearing" as const, hearingId }
      : null;
  })();
  // A hearing's decision is read once for the whole workspace (the header reads it on every tab and the
  // rail acts on it, `decision-14`); the live draft's preview is the tab's own.
  const shared = useDecisionState();
  // A restore puts the version's answers back in Details too (DIAAT-543 AC 5.1.3): shown at once.
  const decisionAnswers = useDecisionAnswers();
  const ownLoad = useDecision(shared && subject === "hearing" ? null : source);
  const load = shared && subject === "hearing" ? shared.load : ownLoad;
  // Opening the tab reads it again, so what Details and Notes changed since shows (DIAAT-539 AC
  // 1.1.7). The decision is made from what is stored, so what they hold that is not saved yet is
  // saved first; and while the tab is open, each save of them that lands reads it again (words
  // dictated from the dock here, a save that was still out when the tab opened).
  const sharedRefresh = shared?.load;
  const workSaved = useWorkSaved();
  const flushWork = workSaved?.flush;
  const opened = useRef(false);
  // What is stored changed (a save landed, the work was deleted): read again, unless a read that
  // started after that change is out or done (`lib/step`), which then has it: so the opening save's
  // own landing, or the Add dialog's answer, is never read twice, however late React shows it.
  const storedStep = workSaved?.storedStep;
  const readStored = useCallback((): Promise<boolean> => {
    if (!sharedRefresh) return load.refresh();
    return storedStep
      ? sharedRefresh.refreshAfter(storedStep())
      : sharedRefresh.refresh();
  }, [sharedRefresh, storedStep, load.refresh]);
  // While the opening save is out, what it saves is read by the opening read that follows it.
  const flushing = useRef(false);
  useEffect(() => {
    if (opened.current || !sharedRefresh) return;
    const { phase } = sharedRefresh;
    if (phase === "idle") return;
    opened.current = true;
    // The workspace's first read, still out, already reads what is stored: with nothing of Details or
    // Notes to save first, there is nothing more to read.
    if (
      phase !== "ready" &&
      phase !== "error" &&
      !(phase === "loading" && flushWork)
    ) {
      return;
    }
    flushing.current = true;
    void (async () => {
      try {
        if (flushWork) await flushWork().catch(() => false);
      } finally {
        flushing.current = false;
      }
      // A read still out (the workspace's first) is followed by another once it answers.
      await sharedRefresh.refresh();
    })();
  }, [sharedRefresh, flushWork]);
  const savedAt = workSaved?.savedAt ?? null;
  const deletedAt = workSaved?.deletedAt ?? null;
  // The count changes on every stored change, so two that land in the same millisecond (the same
  // `savedAt`) are each seen; the times are kept for a context that gives no count.
  const changes = workSaved?.changes ?? null;
  const seen = useRef({ savedAt, deletedAt, changes });
  useEffect(() => {
    const before = seen.current;
    seen.current = { savedAt, deletedAt, changes };
    const changed =
      (changes !== null && changes !== before.changes) ||
      (savedAt !== before.savedAt && savedAt !== null) ||
      (deletedAt !== before.deletedAt && deletedAt !== null);
    if (!changed || flushing.current || !sharedRefresh) return;
    void readStored();
  }, [savedAt, deletedAt, changes, sharedRefresh, readStored]);
  // Saving what the judge types (`decision-17`). `/hearing/current` has nothing to save into.
  const autosave = useAutosave({
    hearingId: subject === "hearing" ? hearingId : null,
    document: load.document,
    apply: load.apply,
    readOnly: subject !== "hearing",
  });
  // The workspace's actions (the header's Mark as issued and Download, the rail's buttons) save what
  // is waiting through this before they send their own request: the state provider is above the tab.
  const registerFlush = shared?.registerFlush;
  const flushWaiting = autosave.flush;
  useEffect(() => {
    if (!registerFlush || subject !== "hearing") return;
    registerFlush(flushWaiting);
    return () => registerFlush(null);
  }, [registerFlush, flushWaiting, subject]);
  // A quote from Ask holds the tab's saves until it is answered (DIAAT-545).
  const registerHold = shared?.registerHold;
  const holdWaiting = autosave.hold;
  useEffect(() => {
    if (!registerHold || subject !== "hearing") return;
    registerHold(holdWaiting);
    return () => registerHold(null);
  }, [registerHold, holdWaiting, subject]);
  // DIAAT-543 (View): `?version=n` shows an older version read only, so a reload, Back and a shared
  // link all land on it. Only a hearing with its own id has versions.
  const versionNumber =
    subject === "hearing"
      ? parseVersionParam(searchParams?.get("version"))
      : null;
  const viewed = useVersionView(hearingId, versionNumber);
  const versionsButton = useRef<HTMLButtonElement | null>(null);
  const focusVersionsButton = useRef(false);
  // "Back to the current draft" removes the banner the focus was on: focus goes to Versions.
  useEffect(() => {
    if (versionNumber === null && focusVersionsButton.current) {
      focusVersionsButton.current = false;
      versionsButton.current?.focus();
    }
  }, [versionNumber]);
  const showVersion = (number: number | null) => {
    const next = new URLSearchParams(searchParams?.toString() ?? "");
    if (number === null) next.delete("version");
    else next.set("version", String(number));
    const query = next.toString();
    const base = pathname ?? ROUTES.workspace(hearingId, "decision");
    router.push(query ? `${base}?${query}` : base, { scroll: false });
  };
  const [showAnswers] = useShowAnswers();
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      await load.refresh();
    } finally {
      setRetrying(false);
    }
  };

  const body = (() => {
    // A recording hearing of Phase 2a has no hearing entity to hold a decision.
    if (subject === "recording" || (subject === "hearing" && !record)) {
      return <DecisionNotAvailable />;
    }
    if (subject === "current") {
      if (!dictation || dictation.phase === "loading")
        return <DecisionLoading />;
      if (dictation.phase === "no-template") {
        return <NoTemplate hearingId={hearingId} copySource={copySource} />;
      }
      if (dictation.phase === "template-unavailable") {
        return (
          <NoTemplate
            hearingId={hearingId}
            copySource={copySource}
            unavailable
          />
        );
      }
    } else if (!record?.template) {
      return (
        <NoTemplate
          hearingId={hearingId}
          copySource={copySource}
          offer={offer}
        />
      );
    }

    const failure: DecisionError | null = load.error;
    // A document is only held for a source; the check also tells the compiler.
    if (!load.document || !source) {
      if (load.phase === "unavailable") return <DecisionNotAvailable />;
      if (failure && TEMPLATE_GONE.has(failure.code)) {
        return (
          <NoTemplate
            hearingId={hearingId}
            copySource={copySource}
            unavailable
          />
        );
      }
      if (failure?.code === "no_template") {
        return <NoTemplate hearingId={hearingId} copySource={copySource} />;
      }
      if (load.phase === "error" || (retrying && failure)) {
        return (
          <DecisionCouldNotLoad
            error={failure}
            onRetry={() => void retry()}
            retrying={retrying}
          />
        );
      }
      return <DecisionLoading />;
    }

    const doc = load.document;
    const viewing = versionNumber !== null;
    const versionControl =
      toolbarActions?.versions ??
      (subject === "hearing" ? (
        <VersionsControl
          hearingId={hearingId}
          caseReference={workspace?.caseReference ?? null}
          document={doc}
          latestDocument={load.latest}
          buttonRef={versionsButton}
          onView={(number) => showVersion(number)}
          onRestored={async (restored, restoredAnswers) => {
            // An answer older than the decision the page now holds (another window restored or saved
            // since, and the page read it): neither its document nor its answers are taken, or Details
            // would save older answers over the newer ones.
            const held = load.latest();
            if (
              held &&
              typeof held.version === "number" &&
              typeof restored.version === "number" &&
              held.version > restored.version
            ) {
              // The answers it put back may still be the stored ones (a quote or a box's save moved the
              // decision on, not another restore): Details shows the hearing's answers as stored now.
              const tags = Object.keys(restoredAnswers);
              if (tags.length > 0 && decisionAnswers?.applyStoredAnswers) {
                try {
                  const stored = await getHearingWorkspace(hearingId);
                  const values =
                    (stored?.form_data as DraftFormData | undefined)?.template
                      ?.values ?? {};
                  await decisionAnswers.applyStoredAnswers(
                    Object.fromEntries(
                      tags.map((tag) => [
                        tag,
                        Object.hasOwn(values, tag)
                          ? (values as Record<string, unknown>)[tag]
                          : null,
                      ])
                    )
                  );
                } catch {
                  // Not read: Details may still show the answers from before the restore, so say so.
                  toast.error(RESTORED_ANSWERS_NOT_SHOWN);
                }
              }
              return;
            }
            load.apply(restored);
            // Restoring while reading an older version ends the reading: the new current is shown.
            if (viewing) showVersion(null);
            // Awaited: the restore holds Details' saves until the page holds these answers.
            if (Object.keys(restoredAnswers).length > 0) {
              await decisionAnswers?.applyStoredAnswers?.(restoredAnswers);
            }
          }}
          onChanged={load.apply}
        />
      ) : undefined);
    return (
      <div className="decision-grid" data-ask-grid="" data-slot="decision-grid">
        <div className="min-w-0">
          <DecisionToolbar
            document={doc}
            showVersions={subject !== "current"}
            actions={{ ...toolbarActions, versions: versionControl }}
            source={source}
            onStored={load.apply}
            download={shared?.download}
            save={autosave}
            viewing={viewing}
          />
          {load.phase === "error" ? (
            <div className="mb-3.5">
              <DecisionRefreshFailed
                onRetry={() => void retry()}
                retrying={retrying}
              />
            </div>
          ) : null}
          {viewing ? (
            <VersionBanner
              number={versionNumber}
              onBack={() => {
                focusVersionsButton.current = true;
                showVersion(null);
              }}
            />
          ) : null}
          {!viewing && doc.state === "issued" ? (
            <Notice variant="blue" className="mb-3.5">
              {ISSUED_NOTICE}
            </Notice>
          ) : null}
          {viewing && !viewed.document ? (
            viewed.phase === "error" ? (
              <VersionCouldNotLoad
                number={versionNumber}
                error={viewed.error}
                onRetry={viewed.retry}
              />
            ) : (
              <VersionLoading number={versionNumber} />
            )
          ) : viewing ? (
            // An older version is read only whatever the API says (DIAAT-543), so nothing is saved from it.
            <DocumentView
              key={`version-${versionNumber}`}
              document={viewed.document ?? doc}
              blockExtras={withQuotes(withSourceLabel(blockExtras), {
                hearingId,
                document: viewed.document ?? doc,
                removable: false,
                apply: load.apply,
              })}
              showAnswers={showAnswers}
              readOnly
              onBlockParagraphs={onBlockParagraphs}
              onBlockServerValueChange={onBlockServerValueChange}
            />
          ) : (
            // Focus leaving a block saves it (a blur bubbles as React's `onBlur`).
            <div onBlur={autosave.onGroupBlur} data-slot="decision-autosave">
              <DocumentView
                key="current"
                document={doc}
                blockExtras={withAutosave(
                  autosave,
                  withQuotes(withSourceLabel(blockExtras), {
                    hearingId,
                    document: doc,
                    // Issued: Remove is absent (DA-13); nothing is stored for `/hearing/current`.
                    removable:
                      subject === "hearing" &&
                      doc.state !== "issued" &&
                      doc.view === undefined,
                    apply: load.apply,
                  }),
                  doc
                )}
                showAnswers={showAnswers}
                // Nothing can be stored for `/hearing/current` (DA-7: the first edit makes the stored
                // decision, which needs a hearing), so words typed there would be lost: read only.
                readOnly={subject === "current"}
                onBlockParagraphs={(tag, paragraphs) => {
                  autosave.onParagraphs(tag, paragraphs);
                  onBlockParagraphs?.(tag, paragraphs);
                }}
                onBlockServerValueChange={(tag, paragraphs) => {
                  autosave.onServerValueChange(tag, paragraphs);
                  onBlockServerValueChange?.(tag, paragraphs);
                }}
              />
            </div>
          )}
        </div>
        <DecisionRail
          document={viewing ? (viewed.document ?? undefined) : doc}
          templateName={
            (viewing ? viewed.document : null)?.template.name ??
            doc.template.name
          }
          hearingId={hearingId}
          showErrorSummary={showErrorSummary ?? shared?.showErrorSummary}
          errorSummaryFocusKey={
            errorSummaryFocusKey ?? shared?.errorSummaryFocusKey
          }
          underChecklist={
            subject === "current" ? (
              <NotLinkedNote />
            ) : shared ? (
              <StatusActions />
            ) : null
          }
        >
          {rail}
        </DecisionRail>
      </div>
    );
  })();

  return (
    <section
      aria-labelledby="workspace-decision-heading"
      data-slot="workspace-decision"
      className="px-4 py-6 sm:px-6"
    >
      {/* The tab's name: the heading the document's own h3s and the rail's h2 cards sit under. */}
      <h2 id={DECISION_HEADING_ID} className="sr-only" tabIndex={-1}>
        Decision
      </h2>
      <AutosaveProvider value={autosave}>
        {/* The Add buttons of the chips and the checklist open the dialog that saves (decision-13b). */}
        <AddAnswerHost latest={load.latest} refresh={readStored}>
          {body}
        </AddAnswerHost>
      </AutosaveProvider>
    </section>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { PreferredNamePrompt } from "@/components/account/preferred-name-prompt";
import RecordAlertBanner from "@/components/audio/recording/record-alert-banner";
import { DictationSwitchedOff } from "@/components/flags/dictation-switched-off";
import { CutoverStatus } from "@/components/workspace/cutover-status";
import { ClearDictationDialog } from "@/components/workspace/dictation/clear-dictation-dialog";
import {
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { LegacyDictationLayout } from "@/components/workspace/dictation/dictation-legacy-layout";
import { DictationPanels } from "@/components/workspace/dictation/dictation-workspace-panels";
import { DictationDock } from "@/components/workspace/dictation/dock";
import { RestoreOfferBanner } from "@/components/workspace/dictation/notes-banners";
import {
  type HearingEntityLink,
  useDictation,
} from "@/components/workspace/dictation/use-dictation";
import {
  useProvideWorkspaceExtras,
  type WorkspaceExtras,
} from "@/components/workspace/extras-context";
import { useLinkedDraftRedirect } from "@/components/workspace/use-linked-draft-redirect";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useCutoverRedirect } from "@/hooks/use-cutover-redirect";
import { usePageTitle } from "@/hooks/use-page-title";
import { ROUTES } from "@/lib/routes";
import type { WorkspaceTab } from "@/lib/workspace/tabs";
import { useRedesignFlag } from "@/providers/runtime-flags";

export type DictationWorkspaceProps =
  | { layout: "legacy" }
  | {
      layout: "workspace";
      /** The tab on show: a change of tab changes what is shown, never the session. */
      tab: WorkspaceTab;
      /** The Notes section named in the address. */
      section?: string;
      /** The tab's own content, drawn under the alerts. */
      children?: React.ReactNode;
    };

/**
 * The dictation page's body and its state (DIAAT-547, workspace-12): everything `/record` does,
 * moved out of `app/record/page.tsx` so the hearing workspace mounts the same one.
 *
 * `layout="legacy"` draws today's page, unchanged. `layout="workspace"` is for
 * `/hearing/current` (SD-22): it is mounted once above the tabs, so moving between tabs never
 * stops, restarts or remounts a recording; it shows the alerts for every tab, publishes what the
 * header needs (`useProvideWorkspaceExtras`) and shares its state with the tab bodies
 * (`useDictationContext`).
 */
export function DictationWorkspace(props: DictationWorkspaceProps) {
  return props.layout === "legacy" ? (
    <LegacyDictation />
  ) : (
    <WorkspaceDictation tab={props.tab} section={props.section}>
      {props.children}
    </WorkspaceDictation>
  );
}

// `/record?mode=screen` and `?mode=upload` stay on the old page: only it says what they mean
// (`mode=screen` changes one line of its description; `upload` has no effect). `mode=mic`, or none,
// is the address the app links to (`DICTATION_HREF`).
function staysOnRecordPage(search: URLSearchParams): boolean {
  const mode = search.get("mode");
  return mode !== null && mode !== "mic";
}

function LegacyDictation() {
  // DIAAT-553 (WCAG 2.4.2). Called before the NOT RECORDING alarm's effect below, which
  // saves this title when it first runs and puts it back; the alarm itself is untouched.
  usePageTitle("Record a decision");
  const dictation = useDictation();
  const { isSpeechAlert, isRecordingActive, pageHasWork, draftLookup } =
    dictation;

  // DIAAT-556, D18, SD-23: with `hearing_workspace` on, `/record` opens the workspace's dictation
  // draft (the same draft: nothing is lost either way). Only once per load, after the first read of
  // the flags, and never while this page holds work (a recording, words, answers, or a draft
  // offered for restore): the navigation would unmount it. Until the draft has been looked for
  // the decision waits, so an offer that is about to appear is not skipped. With the flag off the
  // page is the old one, unchanged: that is the rollback.
  const { redirecting } = useCutoverRedirect({
    to: ROUTES.workspaceCurrent("notes"),
    holdsWork: isRecordingActive || pageHasWork || draftLookup === "offered",
    settled: draftLookup !== "pending",
    staysFor: staysOnRecordPage,
  });

  // Put the alarm in the tab title too. A judge who has switched to the bundle
  // or to another window would otherwise see nothing at all.
  const originalTitleRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (originalTitleRef.current === null) {
      originalTitleRef.current = document.title;
    }
    const original = originalTitleRef.current;
    document.title = isSpeechAlert ? "⚠ NOT RECORDING — check now" : original;
    return () => {
      document.title = original;
    };
  }, [isSpeechAlert]);

  if (redirecting) return <CutoverStatus label="Opening your dictation..." />;
  return <LegacyDictationLayout dictation={dictation} />;
}

/** The CSS variable the sticky alert banner publishes its height in (read by the Notes side list). */
export const RECORD_ALERT_HEIGHT_VAR = "--record-alert-h";

/**
 * A ref for the sticky alert banner: while it is on show its height is published on `<html>` (as
 * the feedback recording bar publishes `--pinned-top`), so what else sticks under it (the Notes
 * section list) starts below it and is not covered. Removed when the banner goes.
 */
function useAlertHeight() {
  return useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const root = document.documentElement;
    const publish = () =>
      root.style.setProperty(
        RECORD_ALERT_HEIGHT_VAR,
        `${element.getBoundingClientRect().height}px`
      );
    publish();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(publish);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(RECORD_ALERT_HEIGHT_VAR);
    };
  }, []);
}

function WorkspaceDictation({
  tab,
  section,
  children,
}: {
  tab: WorkspaceTab;
  section?: string;
  children?: React.ReactNode;
}) {
  // On a hearing entity (workspace-26) the judge's work is the hearing's own, in its store, and the
  // case reference and the template are the hearing's; on `current` it is the live draft.
  const workspace = useWorkspace();
  const record = workspace?.record ?? null;
  const hearingId = workspace?.hearingId ?? null;
  const caseReference = workspace?.caseReference ?? null;
  const saveCaseReference = workspace?.saveCaseReference;
  const saveTemplate = workspace?.saveTemplate;
  const pin = record?.template ?? null;
  const pinId = pin?.id ?? null;
  const pinRevision = pin?.revision ?? null;
  const hearing = useMemo<HearingEntityLink | null>(
    () =>
      record && hearingId && saveCaseReference && saveTemplate
        ? {
            id: hearingId,
            template: pinId ? { id: pinId, revision: pinRevision } : null,
            caseReference,
            saveCaseReference,
            saveTemplate,
          }
        : null,
    [
      record,
      hearingId,
      pinId,
      pinRevision,
      caseReference,
      saveCaseReference,
      saveTemplate,
    ]
  );
  // Dictation left under another template's box is kept apart and not printed (workspace-13).
  const dictation = useDictation({
    variant: "workspace",
    keepOtherTemplateSections: true,
    hearing,
  });
  const {
    templateName,
    hasHearingForm,
    startedPending,
    isSubmitting,
    handleSubmitHearing,
    discardDraft,
    handleCopyText,
    handleClearDictation,
    hasCopiedText,
    missingCount,
    wordCount,
    isRecordingActive,
    hasDictation,
    decisionInputs,
    answers,
    workSaved,
    pageHasWork,
    isSpeechAlert,
    recordAlert,
    dismissRecordAlert,
    details,
    clearDialogOpen,
    setClearDialogOpen,
    restoreOffer,
    restoreOfferedDraft,
    discardOfferedDraft,
  } = dictation;
  const alertRef = useAlertHeight();
  const hearingRecordsOn = useRedesignFlag("hearing_records");
  // `current` goes to the hearing its draft is linked to, if one is (a link is the judge's alone).
  useLinkedDraftRedirect({
    enabled: hearing === null && hearingRecordsOn,
    settled: dictation.draftLookup === "settled",
    holdsWork:
      dictation.isRecordingActive ||
      dictation.pageHasWork ||
      dictation.draftLookup === "offered",
    tab,
  });
  // The error summary is on show: the page title starts "Error: " (AC-X7).
  const errorTitle =
    tab === "details" && Object.keys(details.errors).length > 0;

  // `handleSubmitHearing` and `discardDraft` change with the page's work, which changes with every
  // word dictated; the shell is given stable functions that call the latest, so it is not drawn
  // again for each one.
  const latest = useRef({
    handleSubmitHearing,
    discardDraft,
    handleCopyText,
    handleClearDictation,
  });
  useEffect(() => {
    latest.current = {
      handleSubmitHearing,
      discardDraft,
      handleCopyText,
      handleClearDictation,
    };
  });
  const submitHearing = useCallback(
    () => latest.current.handleSubmitHearing(),
    []
  );
  const discard = useCallback(() => latest.current.discardDraft(), []);
  const copyText = useCallback(() => latest.current.handleCopyText(), []);
  // The dock's Clear dictation asks first, in a named dialog (workspace-27, S-5.6): this opens it,
  // and the dialog's confirm calls the live handler.
  const clearDictation = useCallback(
    async () => setClearDialogOpen(true),
    [setClearDialogOpen]
  );
  const confirmClear = useCallback(
    () => latest.current.handleClearDictation(),
    []
  );

  const context = useMemo<DictationContextValue>(
    () => ({
      templateName,
      canSubmit: hasHearingForm,
      isSubmitting,
      submitHearing,
      discardDraft: discard,
      missingCount,
      wordCount,
      isRecordingActive,
      hasDictation,
      copyText,
      clearDictation,
      hasCopiedText,
      decisionInputs,
      answers,
      workSaved,
    }),
    [
      templateName,
      hasHearingForm,
      isSubmitting,
      submitHearing,
      discard,
      missingCount,
      wordCount,
      isRecordingActive,
      hasDictation,
      copyText,
      clearDictation,
      hasCopiedText,
      decisionInputs,
      answers,
      workSaved,
    ]
  );

  // What the shell's header, badges and title read. The title's alarm goes through `alarm`
  // alone: the workspace's one title hook owns `document.title` (SD-22).
  const extras = useMemo<WorkspaceExtras>(
    () => ({
      primaryAction: hasHearingForm
        ? {
            label: "Submit hearing",
            busyLabel: "Submitting...",
            busy: isSubmitting,
            onClick: () => void submitHearing(),
          }
        : undefined,
      discardAction: pageHasWork
        ? { label: "Discard dictation", onClick: () => void discard() }
        : undefined,
      templateName: templateName ?? undefined,
      detailsMissing: hasHearingForm ? missingCount : undefined,
      hasDictatedWords: hasDictation,
      hasWork: pageHasWork,
      detailsDone: hasHearingForm && !startedPending && missingCount === 0,
      alarm: isSpeechAlert,
      errorTitle,
    }),
    [
      hasHearingForm,
      startedPending,
      isSubmitting,
      submitHearing,
      pageHasWork,
      discard,
      templateName,
      missingCount,
      hasDictation,
      isSpeechAlert,
      errorTitle,
    ]
  );
  useProvideWorkspaceExtras(extras);

  return (
    <DictationContextProvider value={context}>
      {/* The first time they record: how their name appears (never mid-recording). */}
      {!isRecordingActive && <PreferredNamePrompt place={tab} />}
      {/* Above the tab body, for every tab: a judge on Details while recording still sees each
          DIAAT-297 alert and can stop, and (sticky, as `DictationSwitchedOff` is) still sees it
          when they have scrolled down a long Notes tab. The restore offer (workspace-27) sits under
          them, in the page and not a toast, and stays until it is answered (D24). */}
      <DictationSwitchedOff focusable />
      <RecordAlertBanner
        alert={recordAlert}
        onDismiss={dismissRecordAlert}
        className="sticky top-[var(--pinned-top)] z-50 shrink-0"
        ref={alertRef}
      />
      {restoreOffer ? (
        <RestoreOfferBanner
          offer={restoreOffer}
          onRestore={restoreOfferedDraft}
          onDiscard={discardOfferedDraft}
        />
      ) : null}
      <DictationPanels dictation={dictation} tab={tab} section={section} />
      {children}
      {/* The one dock, for Notes and Details alike (SD-22): it is not under a tab, so a recording
          that carries on while the judge is on Details can still be paused and watched. */}
      {/* On Transcript (a hearing entity has one) the dock is shown only while recording, so a
          recording that carries on can still be paused and watched (SD-22). */}
      {tab !== "transcript" || isRecordingActive ? (
        <DictationDock dictation={dictation} onDecision={tab === "decision"} />
      ) : null}
      <ClearDictationDialog
        open={clearDialogOpen}
        onOpenChange={setClearDialogOpen}
        isRecording={isRecordingActive}
        onClear={confirmClear}
      />
    </DictationContextProvider>
  );
}

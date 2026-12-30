"use client";

import { Mic } from "lucide-react";
import Link from "next/link";
import { useRouter, useSelectedLayoutSegments } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";
import { NotAvailableInRole } from "@/components/access/require-permission";
import { HearingRecordingsOnly } from "@/components/jurisdiction/hearing-recordings-only";
import { JobNotFound } from "@/components/recording/transcript/job-not-found";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useAskLayout } from "@/components/workspace/ask/use-ask-layout";
import { AskSlot } from "@/components/workspace/ask-slot";
import { DecisionStateProvider } from "@/components/workspace/decision/use-decision-state";
import { QuotesProvider } from "@/components/workspace/decision/use-quotes";
import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { TabBody } from "@/components/workspace/tab-body";
import { TabNav } from "@/components/workspace/tab-nav";
import { ExportTranscriptHost } from "@/components/workspace/transcript/export-transcript";
import { PlayMomentProvider } from "@/components/workspace/transcript/play-moment";
import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import {
  useHearingEntityLoad,
  useHearingLoad,
} from "@/components/workspace/use-hearing-load";
import {
  useWorkspaceFlags,
  type WorkspaceFlags,
} from "@/components/workspace/use-workspace-flags";
import { useWorkspaceTitle } from "@/components/workspace/use-workspace-title";
import {
  HearingWorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import { WorkspaceDrawers } from "@/components/workspace/workspace-drawers";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { useHearingsListHref } from "@/hooks/use-hearings-list-href";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";
import { DICTATION_BASE_PATH } from "@/lib/navigation";
import { jobPath } from "@/lib/recording/routes";
import { ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  availableTabs,
  defaultTab,
  parseTabSegments,
  subjectOf,
  TAB_LABELS,
  tabHref,
  type WorkspaceSubject,
} from "@/lib/workspace/tabs";
import { useAccess } from "@/providers/access";

// Not `aria-busy`: that on a live region, or on an ancestor of one, holds its announcements back.
// The status is on the page empty and given its words after mount (WCAG 4.1.3).
function WorkspaceLoading({ label }: { label: string }) {
  const said = useStatusAfterMount(label);
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <p role="status" className="text-muted-foreground">
        {said}
      </p>
    </div>
  );
}

function CouldNotLoad({
  onRetry,
  what = "recording",
}: {
  onRetry: () => void;
  what?: "recording" | "hearing";
}) {
  useWorkspaceTitle([
    `${what === "hearing" ? "Hearing" : "Recording"} could not be loaded`,
  ]);
  // The live words of HearingPage (DIAAT-334 and before).
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <h1 className="text-2xl font-bold">This {what} could not be loaded</h1>
      <p className="text-muted-foreground">
        Check your connection, then try again.
      </p>
      <button
        type="button"
        className="rounded-md border px-4 py-2"
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}

function NotFound() {
  useWorkspaceTitle(["Transcript not found"]);
  return <JobNotFound />;
}

/** A hearing entity that is not the caller's, is in another jurisdiction, or does not exist (the API answers alike). */
function HearingNotFound() {
  useWorkspaceTitle(["Hearing not found"]);
  const listHref = useHearingsListHref("hearing");
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <h1 className="text-2xl font-bold">Hearing not found</h1>
      <p className="text-muted-foreground">
        It may have been deleted, or it is not available in this jurisdiction.
      </p>
      <Button asChild>
        <Link href={listHref}>Go to your hearings</Link>
      </Button>
    </div>
  );
}

function DictationOff() {
  useWorkspaceTitle(["Dictation is switched off"]);
  return (
    <EmptyState
      icon={<Mic />}
      headingLevel={1}
      title="Dictation is switched off"
      description="An administrator has switched dictation off, so there is nothing to open here."
      action={
        <Button asChild>
          <Link href={ROUTES.home}>Go to your home page</Link>
        </Button>
      }
    />
  );
}

/**
 * The hearing workspace (DIAAT-556, SD-22): the page of one hearing at `/hearing/<id>/<tab>`,
 * or of the live dictation draft at `/hearing/current/<tab>`. It is the layout's client part, so
 * it stays mounted as the tab changes (a recording under way is not ended by moving between tabs)
 * and chooses the tab's content from the address (`useSelectedLayoutSegments`).
 *
 * Flag rules (SD-23): nothing is shown until the flags have been read once; with
 * `hearing_workspace` off the old page of the same hearing is where the visitor goes (replace, so
 * Back does not return here); a flag that changes later moves nothing.
 */
export function HearingWorkspace({
  hearingId,
  children,
}: {
  hearingId: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const flags = useWorkspaceFlags();
  // From `hearing_records` the id of a hearing is a hearing entity's (workspace-26); without it, a
  // recording hearing's, as in Phase 2a.
  const subject = subjectOf(hearingId, flags?.hearingRecords === true);
  const off = flags !== null && !flags.hearingWorkspace;
  const legacy =
    subject === "current" ? DICTATION_BASE_PATH : jobPath(hearingId);

  // Once: a re-render, or a router that is not the same object, must not send it twice.
  const sent = useRef(false);
  useEffect(() => {
    if (!off || sent.current) return;
    sent.current = true;
    router.replace(legacy);
  }, [off, legacy, router]);

  if (flags === null || off) {
    return <WorkspaceLoading label="Loading the hearing..." />;
  }
  return (
    <>
      {/* Keyed by the hearing: another hearing is another workspace, never the same one re-aimed. */}
      <WorkspaceGate
        key={hearingId}
        hearingId={hearingId}
        subject={subject}
        flags={flags}
      />
      {children}
    </>
  );
}

/** Permission, then the hearing: a role that cannot use a kind of hearing never fetches it. */
function WorkspaceGate({
  hearingId,
  subject,
  flags,
}: {
  hearingId: string;
  subject: WorkspaceSubject;
  flags: WorkspaceFlags;
}) {
  const { can } = useAccess();
  const tabs = availableTabs(subject, flags, can);

  if (subject === "current") {
    if (tabs.length === 0) {
      return can("dictation.use") && !flags.dictationEnabled ? (
        <DictationOff />
      ) : (
        <NotAvailableInRole />
      );
    }
    return (
      <HearingWorkspaceProvider hearingId={hearingId} initialHearing={null}>
        <WorkspaceShell hearingId={hearingId} subject={subject} flags={flags} />
      </HearingWorkspaceProvider>
    );
  }
  if (subject === "hearing") {
    // A hearing entity (workspace-26): any role that has a tab for it may open it; only the
    // Transcript tab needs hearing recordings (it says so itself).
    if (tabs.length === 0) {
      return can("dictation.use") && !flags.dictationEnabled ? (
        <DictationOff />
      ) : (
        <NotAvailableInRole />
      );
    }
    return <LoadedEntity hearingId={hearingId} flags={flags} />;
  }
  if (!can("recording.own") || tabs.length === 0) return <NotAvailableInRole />;
  return (
    <HearingRecordingsOnly>
      <LoadedHearing hearingId={hearingId} subject={subject} flags={flags} />
    </HearingRecordingsOnly>
  );
}

function LoadedHearing({
  hearingId,
  subject,
  flags,
}: {
  hearingId: string;
  subject: WorkspaceSubject;
  flags: WorkspaceFlags;
}) {
  const { load, retry } = useHearingLoad(hearingId);
  if (load.kind === "missing") return <NotFound />;
  if (load.kind === "failed") return <CouldNotLoad onRetry={retry} />;
  if (load.kind === "loading") {
    return <WorkspaceLoading label="Loading the recording..." />;
  }
  return (
    <HearingWorkspaceProvider
      hearingId={hearingId}
      initialHearing={load.hearing}
    >
      <WorkspaceShell hearingId={hearingId} subject={subject} flags={flags} />
    </HearingWorkspaceProvider>
  );
}

/** A hearing entity (workspace-26): its record, then its recording when it has one. */
function LoadedEntity({
  hearingId,
  flags,
}: {
  hearingId: string;
  flags: WorkspaceFlags;
}) {
  const { load, retry } = useHearingEntityLoad(hearingId);
  if (load.kind === "missing") return <HearingNotFound />;
  if (load.kind === "failed")
    return <CouldNotLoad onRetry={retry} what="hearing" />;
  if (load.kind === "loading") {
    return <WorkspaceLoading label="Loading the hearing..." />;
  }
  return (
    <HearingWorkspaceProvider
      hearingId={hearingId}
      initialHearing={load.hearing}
      initialRecord={load.record}
    >
      <WorkspaceShell hearingId={hearingId} subject="hearing" flags={flags} />
    </HearingWorkspaceProvider>
  );
}

function WorkspaceShell({
  hearingId,
  subject,
  flags,
}: {
  hearingId: string;
  subject: WorkspaceSubject;
  flags: WorkspaceFlags;
}) {
  return (
    <WorkspaceExtrasProvider>
      <TranscriptHandleProvider>
        {/* A quote's time button on the Decision tab asks the Transcript tab to play (DIAAT-545). */}
        <PlayMomentProvider>
          <WorkspaceFrame
            hearingId={hearingId}
            subject={subject}
            flags={flags}
          />
        </PlayMomentProvider>
      </TranscriptHandleProvider>
    </WorkspaceExtrasProvider>
  );
}

function WorkspaceFrame({
  hearingId,
  subject,
  flags,
}: {
  hearingId: string;
  subject: WorkspaceSubject;
  flags: WorkspaceFlags;
}) {
  const router = useRouter();
  const { can } = useAccess();
  const workspace = useWorkspace();
  // `has-ask`: Ask is docked beside the hearing (prototype `.hws.has-ask`). The width itself is
  // `--ask-w`, published on <html> by the slot, so the footer and the dock read it too.
  const hasAsk = useAskLayout().docked;
  const hearing = workspace?.hearing ?? null;
  const selection = parseTabSegments(useSelectedLayoutSegments());
  const tabs = availableTabs(subject, flags, can);
  const fallback = defaultTab(tabs, {
    current: subject === "current",
    recordingCompleted: hearing?.days.some((day) => day.status === "COMPLETED"),
  });
  const tab =
    selection.kind === "tab" && tabs.includes(selection.tab)
      ? selection.tab
      : null;
  const section = selection.kind === "tab" ? selection.section : undefined;
  // The live draft always; a hearing entity when it has Notes or Details for this role.
  const hasDictationTabs =
    subject === "current" ||
    (subject === "hearing" &&
      (tabs.includes("notes") || tabs.includes("details")));

  // No tab, or one that does not apply (a hearing with no decision, `decision` with its flag
  // off): the default tab, with no message. `replace`, so Back does not return to the bare address.
  const sentTo = useRef<string | null>(null);
  useEffect(() => {
    if (tab !== null) {
      sentTo.current = null;
      return;
    }
    const to = tabHref(hearingId, fallback);
    if (sentTo.current === to) return;
    sentTo.current = to;
    router.replace(to);
  }, [tab, fallback, hearingId, router]);

  // A generic title, never the case reference: it can name the parties, and the title reaches
  // browser history, bookmarks, the window switcher and a shared screen's tab strip.
  useWorkspaceTitle([
    subject === "current" ? "Current hearing" : "Hearing",
    TAB_LABELS[tab ?? fallback],
  ]);

  if (tab === null) return <WorkspaceLoading label="Opening the hearing..." />;
  // The decision's state for the header on every tab and the Decision tab's rail (`decision-14`): read
  // once per workspace load, only for a hearing with a real id and a template, with `decision_tab` on
  // and for a judge who has the tab.
  const decisionTabOpen = flags.decisionTab && can("hearing.own");
  const decisionActions = decisionTabOpen && subject === "hearing";
  return (
    <DecisionStateProvider
      enabled={decisionActions && Boolean(workspace?.record?.template)}
      hearingId={hearingId}
      templateId={workspace?.record?.template?.id ?? null}
    >
      {/* Quote (DIAAT-545 AC 7.1.1): on a passage and on a source in Ask, only where a quote can be
      made (as the Transcript tab decides it): one provider, so the two stay in step. */}
      <QuotesScope
        on={
          tabs.includes("decision") &&
          subject === "hearing" &&
          Boolean(workspace?.record?.template)
        }
        hearingId={hearingId}
      >
        <div
          data-slot="hearing-workspace"
          // `--ask-w` is the width Ask takes beside the workspace: 0 (`:root`) until the panel is
          // docked, when the slot publishes 380px (prototype 725-727). It is the second column, which
          // is the prototype's `padding-right: var(--ask-w)`.
          className={cn(
            "grid min-w-0 grid-cols-[minmax(0,1fr)_var(--ask-w,0px)]",
            hasAsk && "has-ask"
          )}
        >
          <div data-slot="workspace-main" className="min-w-0">
            <WorkspaceHeader
              hearingId={hearingId}
              subject={subject}
              tab={tab}
              decisionTab={flags.decisionTab}
              decisionActions={decisionActions}
            />
            <TabNav hearingId={hearingId} tabs={tabs} current={tab} />
            <div data-slot="workspace-body" className="min-w-0">
              {hasDictationTabs ? (
                // One dictation above every tab, so a recording survives a tab change (SD-22): it
                // is not under TabBody, which the tab changes. On a hearing entity it keeps its work
                // in the hearing's own store (workspace-26).
                <DictationWorkspace
                  layout="workspace"
                  tab={tab}
                  section={section}
                >
                  <TabBody
                    tab={tab}
                    subject={subject}
                    section={section}
                    decisionTab={tabs.includes("decision")}
                  />
                </DictationWorkspace>
              ) : (
                <TabBody
                  tab={tab}
                  subject={subject}
                  section={section}
                  decisionTab={tabs.includes("decision")}
                />
              )}
            </div>
          </div>
          <AskSlot tab={tab} />
          {/* About this recording and History (workspace-8): in the shell, so any tab can open them. */}
          <WorkspaceDrawers />
          {/* Export transcript (workspace-22): its dialog, opened from the menu, the toolbar or the drawer. */}
          <ExportTranscriptHost />
        </div>
      </QuotesScope>
    </DecisionStateProvider>
  );
}

function QuotesScope({
  on,
  hearingId,
  children,
}: {
  on: boolean;
  hearingId: string;
  children: ReactNode;
}) {
  // Always mounted, so turning quotes on (a template pinned while recording) never remounts the workspace.
  return (
    <QuotesProvider hearingId={hearingId} enabled={on}>
      {children}
    </QuotesProvider>
  );
}

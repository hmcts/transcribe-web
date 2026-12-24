"use client";

import { HearingRecordingsOnly } from "@/components/jurisdiction/hearing-recordings-only";
import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import { QuotesProvider } from "@/components/workspace/decision/use-quotes";
import { NoRecordingState } from "@/components/workspace/transcript/recording-states";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  TAB_LABELS,
  type WorkspaceSubject,
  type WorkspaceTab,
} from "@/lib/workspace/tabs";

/**
 * What a tab shows. Transcript is `TranscriptTab` (workspace-5: the old hearing view's player,
 * search, days and edits, without its page chrome, which the shell's header and drawers hold).
 * Notes and Details of the live dictation are drawn by `DictationWorkspace` (workspace-12).
 * Decision is `DecisionTab` (decision-11: read only; the editing, checklist, status, download,
 * versions and quotes are the units after it).
 */
export function TabBody({
  tab,
  subject,
  section,
  decisionTab = false,
}: {
  tab: WorkspaceTab;
  subject: WorkspaceSubject;
  /** The Notes section named in the address (`/notes/<section>`). */
  section?: string;
  /** The Decision tab applies to this visitor (its flag is on and the role has it): Quote may be offered. */
  decisionTab?: boolean;
}) {
  const workspace = useWorkspace();
  const hearing = workspace?.hearing ?? null;

  if (tab === "transcript") {
    // A recording hearing is already behind HearingRecordingsOnly (the workspace's load);
    // for a hearing that may hold other things (2c) only this tab needs it (DIAAT-330).
    // A hearing entity may hold no recording (workspace-26): the tab says so and offers to add one.
    // Quote (DIAAT-545): only a hearing entity with a template can hold a decision, and only a
    // visitor who has the Decision tab may add to it. The provider loads the decision for the buttons.
    const quotable =
      decisionTab && subject === "hearing" && !!workspace?.record?.template;
    const view = hearing ? (
      quotable && workspace ? (
        <QuotesProvider hearingId={workspace.hearingId}>
          <TranscriptTab />
        </QuotesProvider>
      ) : (
        <TranscriptTab />
      )
    ) : subject === "hearing" ? (
      <NoRecordingState hearingId={workspace?.hearingId} />
    ) : null;
    return subject === "hearing" ? (
      <HearingRecordingsOnly>{view}</HearingRecordingsOnly>
    ) : (
      view
    );
  }

  // The live dictation (`current`) draws Notes and Details itself, above the tabs, so a recording
  // survives a tab change (workspace-12, SD-22); this has nothing to add for them.
  // On a hearing entity they are drawn the same way, once there is a dictation to draw them.
  if (
    (subject === "current" || subject === "hearing") &&
    (tab === "notes" || tab === "details")
  ) {
    return null;
  }

  if (tab === "decision") return <DecisionTab subject={subject} />;

  const label = TAB_LABELS[tab];
  return (
    <section
      aria-labelledby={`workspace-${tab}-heading`}
      data-slot={`workspace-${tab}`}
      data-section={section}
      className="px-4 py-6 sm:px-6"
    >
      <h2 id={`workspace-${tab}-heading`} className="text-lg font-semibold">
        {label}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {label} will appear here.
      </p>
    </section>
  );
}

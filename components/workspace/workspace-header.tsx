"use client";

import {
  CalendarDays,
  ChevronRight,
  CircleAlert,
  Download,
  FileText,
  Scale,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { DownloadFeedback } from "@/components/workspace/decision/download-button";
import { ActionFailureAlert } from "@/components/workspace/decision/status-actions";
import { useDecisionState } from "@/components/workspace/decision/use-decision-state";
import { useWorkspaceExtras } from "@/components/workspace/extras-context";
import { HeaderCaseReference } from "@/components/workspace/header-case-reference";
import { HearingMenu } from "@/components/workspace/hearing-menu";
import { Journey } from "@/components/workspace/journey";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useHearingsListHref } from "@/hooks/use-hearings-list-href";
import { headerAction } from "@/lib/decision/status-actions";
import { formatHearingDate } from "@/lib/recording/hearing-date";
import { tribunalName } from "@/lib/recording/tribunal";
import { journeySteps } from "@/lib/workspace/journey";
import { headerStatus } from "@/lib/workspace/status";
import { dayCountText, hearingDateText } from "@/lib/workspace/summary";
import {
  tabHref,
  type WorkspaceSubject,
  type WorkspaceTab,
} from "@/lib/workspace/tabs";
import { useJurisdiction } from "@/providers/jurisdiction";

/** What the header calls the live dictation draft: it has no case reference of its own in 2a. */
export const CURRENT_HEARING_NAME = "Current hearing";

/**
 * The workspace header (DIAAT-556, S-3.1, prototype 2330-2368): breadcrumb, the reference as the
 * page's one h1 with the status badge beside it, the summary, the journey, and on the right the
 * primary action and the `⋯` menu. "Change case reference" sits under the title (workspace-4;
 * not offered for the live dictation, which has no stored reference in 2a). Under 760 px the actions move under the title and the summary takes the full width.
 *
 * Reads the hearing and the extras from the workspace around it; nothing in it knows of the
 * dictation code.
 *
 * With `decision_tab` on, for a hearing with a real id, the primary action is the decision's, not
 * Submit hearing (DA-19, `decision-14`): it follows the decision's state, which the workspace reads once
 * (`useDecisionState`); the badge and the journey read the same state.
 */
export function WorkspaceHeader({
  hearingId,
  subject,
  tab,
  decisionTab,
  decisionActions = false,
}: {
  hearingId: string;
  subject: WorkspaceSubject;
  /** The open tab: on Notes the dock's Record is the one primary control (AC-X16). */
  tab: WorkspaceTab;
  decisionTab: boolean;
  /**
   * The decision's actions replace Submit hearing (DA-19): `decision_tab` is on, the judge has
   * `hearing.own`, and the hearing has a real id. Never for the live draft, where nothing can be stored.
   */
  decisionActions?: boolean;
}) {
  const listHref = useHearingsListHref(subject);
  const workspace = useWorkspace();
  const hearing = workspace?.hearing ?? null;
  const { current: jurisdiction } = useJurisdiction();
  // With or without a recording: a hearing made by New hearing is in a tribunal too.
  const tribunal = tribunalName(hearing?.tribunal, jurisdiction);
  const record = workspace?.record ?? null;
  const extras = useWorkspaceExtras();
  // The one stored case reference (D41): the hearing entity's, else the recording hearing's.
  const reference =
    workspace?.caseReference || hearing?.caseReference || CURRENT_HEARING_NAME;
  const decision = useDecisionState();
  // The server says the decision is not on here: the old way of submitting stays (nothing is lost).
  const replaced = decisionActions && decision?.load.phase !== "unavailable";
  const decisionStatus = decision?.state ?? null;
  const { status, notes } = headerStatus(hearing, decisionStatus, {
    started: extras.hasWork,
  });
  const steps = journeySteps({
    subject,
    hearing,
    decisionTab,
    decisionDone: decisionStatus === "ready" || decisionStatus === "issued",
    issued: decisionStatus === "issued",
    // A hearing entity has Details and Notes steps once its dictation is on the page.
    dictation:
      subject === "current" ||
      (subject === "hearing" && extras.detailsDone !== undefined),
    detailsDone: extras.detailsDone,
    hasDictatedWords: extras.hasDictatedWords,
  });

  const date = hearing
    ? hearingDateText(hearing)
    : record?.hearing_date
      ? formatHearingDate(record.hearing_date)
      : null;
  const days = hearing ? dayCountText(hearing) : null;
  const primary = replaced ? undefined : extras.primaryAction;
  const decisionAction = replaced
    ? headerAction({ state: decisionStatus, onDecisionTab: tab === "decision" })
    : null;
  // One primary control per screen (AC-X16): on Notes the dock's Record is it, and on the Decision
  // tab the rail's button is, so the header's has the weight of a secondary button there.
  const decisionVariant =
    decisionAction?.primary && tab !== "notes" && tab !== "decision"
      ? "default"
      : "outline";

  return (
    <div
      data-slot="workspace-header"
      className="border-b border-border px-4 pt-4 pb-4 sm:px-6"
    >
      <nav aria-label="Breadcrumb">
        <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-sm text-muted-foreground">
          <li>
            <Link
              href={listHref}
              // 24 px tall, so it is a target on a touch screen (WCAG 2.5.8).
              className="inline-flex min-h-6 items-center underline-offset-4 hover:underline"
            >
              Hearings
            </Link>
          </li>
          <li aria-hidden="true" className="flex items-center">
            <ChevronRight className="size-3" />
          </li>
          <li
            aria-current="page"
            className="min-w-0 wrap-anywhere text-foreground"
          >
            {reference}
          </li>
        </ol>
      </nav>

      <div className="mt-2 flex items-start justify-between gap-4 max-[761px]:flex-col">
        <div className="min-w-0 grow max-[761px]:w-full">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="min-w-0 text-2xl font-bold wrap-anywhere max-[761px]:[overflow-wrap:break-word]">
              {reference}
            </h1>
            <StatusBadge status={status} srPrefix="Status: " />
            {notes.map((note) => (
              <span
                key={note.text}
                data-tone={note.tone}
                className={
                  note.tone === "error"
                    ? "inline-flex items-center gap-1 text-sm font-medium text-destructive"
                    : "text-sm text-muted-foreground"
                }
              >
                {note.tone === "error" ? (
                  <CircleAlert aria-hidden="true" className="size-4" />
                ) : null}
                {note.text}
              </span>
            ))}
          </div>
          <HeaderCaseReference />
          <ul
            aria-label="Hearing summary"
            className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm text-muted-foreground"
          >
            {tribunal ? (
              <li className="inline-flex items-center gap-1.5 wrap-anywhere">
                <Scale aria-hidden="true" className="size-3.5" />
                {tribunal}
              </li>
            ) : null}
            {date ? (
              <li className="inline-flex items-center gap-1.5">
                <CalendarDays aria-hidden="true" className="size-3.5" />
                {date}
                {days ? ` · ${days}` : ""}
              </li>
            ) : null}
            {subject !== "recording" && extras.templateName ? (
              <li className="inline-flex items-center gap-1.5 wrap-anywhere">
                <FileText aria-hidden="true" className="size-3.5" />
                <span>
                  Template:{" "}
                  <Link
                    href={tabHref(hearingId, "details")}
                    className="text-foreground underline underline-offset-4"
                  >
                    {extras.templateName}
                  </Link>
                </span>
              </li>
            ) : null}
            {extras.summaryExtra ? <li>{extras.summaryExtra}</li> : null}
          </ul>
        </div>

        <div
          data-slot="workspace-actions"
          className="flex shrink-0 items-center gap-2 max-[761px]:w-full max-[761px]:flex-wrap"
        >
          {primary ? (
            <Button
              type="button"
              // One primary control per screen (AC-X16): on Notes the dock's Record is it, so
              // Submit hearing has the weight of a secondary button there.
              variant={tab === "notes" ? "outline" : "default"}
              aria-disabled={primary.busy || undefined}
              onClick={() => {
                if (!primary.busy) primary.onClick();
              }}
            >
              {primary.busy ? primary.busyLabel : primary.label}
            </Button>
          ) : null}
          {decisionAction && decision ? (
            decisionAction.link ? (
              <Button asChild variant={decisionVariant}>
                <Link href={tabHref(hearingId, "decision")}>
                  {decisionAction.label}
                </Link>
              </Button>
            ) : decisionAction.kind === "download" ? (
              <Button
                ref={decision.download.buttonRef}
                type="button"
                variant="outline"
                aria-disabled={
                  decision.download.state.phase === "preparing" || undefined
                }
                onClick={() => decision.download.start()}
              >
                <Download aria-hidden="true" />
                {decisionAction.label}
              </Button>
            ) : (
              <Button
                type="button"
                variant={decisionVariant}
                aria-disabled={decision.busy ? true : undefined}
                onClick={() => {
                  if (!decision.busy) void decision.markIssued();
                }}
              >
                {decision.busy === "issued"
                  ? "Marking as issued…"
                  : decisionAction.label}
              </Button>
            )
          ) : null}
          <HearingMenu
            hearingId={hearingId}
            subject={subject}
            reference={reference}
            hearing={hearing}
          />
        </div>
      </div>

      {replaced && decision && tab !== "decision" ? (
        // What the header's actions say when the Decision tab is not there to say it (D24: the page's
        // own copy). The download's status line is always mounted, so a change in it is announced.
        <div data-slot="decision-header-feedback" className="mt-2">
          {decisionAction?.kind === "download" ? (
            <DownloadFeedback download={decision.download} />
          ) : null}
          {/* The page's own sentence for a change of state (D24): the rail says it on the Decision tab,
              so here it is said on every other tab ("Marked as issued", "No longer ready: ..."). Always
              mounted and never display:none while empty, so a change in it is announced. */}
          <p
            role="status"
            aria-live="polite"
            data-slot="decision-header-status"
            className="text-sm text-muted-foreground"
          >
            {decision.statusText}
          </p>
          {decision.failure ? (
            <ActionFailureAlert failure={decision.failure} />
          ) : null}
          {decision.load.phase === "error" && !decision.document ? (
            // The first read failed: Submit hearing is gone and nothing else is there, so say so and offer a retry.
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>The decision couldn't be read.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void decision.load.refresh()}
              >
                Try again
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {steps.length > 0 ? (
        <div className="mt-3.5">
          <Journey steps={steps} />
        </div>
      ) : null}
    </div>
  );
}

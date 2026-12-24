"use client";

import { CircleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OpenHearingsCard } from "@/components/hearings/today/open-hearings-card";
import { ResumeCard } from "@/components/hearings/today/resume-card";
import { StartActions } from "@/components/hearings/today/start-actions";
import { TodayCards } from "@/components/hearings/today/today-cards";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { hearingHrefFor } from "@/hooks/use-hearing-href";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";
import { greetingHeading, todayEyebrow } from "@/lib/hearings/greeting";
import type { HearingSources } from "@/lib/hearings/list-model";
import { hearingHref } from "@/lib/hearings/routes";
import { decisionDraftItem, openHearings } from "@/lib/hearings/today";
import type { HearingListItem } from "@/lib/hearings/types";
import { useHearingList } from "@/lib/hearings/use-hearing-list";
import { getFullNameFromEmail } from "@/lib/utils";
import { useJurisdiction } from "@/providers/jurisdiction";
import {
  useDecisionTab,
  useHearingWorkspace,
  useRedesignFlag,
} from "@/providers/runtime-flags";
import { useTranscripts } from "@/providers/transcripts";
import { useUserSettings } from "@/providers/user-settings";

// DIAAT-552a: Today (P:2175-2227 `views.today`). Greeting, the way back to a
// dictation draft, the three ways to start, and the open hearings, with the
// transcribing and needs-attention cards (hearings-9) in the right-hand
// column. Nothing here polls: the recordings source polls only while a
// recording is in flight, and Today only reads it (A1-552 poll cost).

/** A minute is the finest thing the page says about the time. */
const CLOCK_TICK_MS = 60_000;

function useNowMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

function LoadingHearings() {
  // The status is not inside the `aria-busy` skeleton: `aria-busy` on an ancestor of a live
  // region holds its announcements back. It is on the page empty and filled after mount.
  const said = useStatusAfterMount("Loading your hearings");
  return (
    <section aria-labelledby="open-h">
      <h2 id="open-h" className="mb-3 text-base font-semibold">
        Your open hearings
      </h2>
      <div role="status" className="sr-only">
        {said}
      </div>
      <div
        aria-busy="true"
        className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm"
      >
        {[0, 1, 2].map((row) => (
          <Skeleton
            key={row}
            aria-hidden="true"
            className="h-12 w-full motion-reduce:animate-none"
          />
        ))}
      </div>
    </section>
  );
}

function CouldNotLoad({
  what,
  onTryAgain,
}: {
  what: string;
  onTryAgain: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm"
    >
      <CircleAlert className="size-5 shrink-0 text-destructive" aria-hidden />
      <p className="min-w-0 flex-1 font-medium">
        We couldn&apos;t load your {what}. Try again.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onTryAgain}>
        Try again
      </Button>
    </div>
  );
}

/** The sources this user has, and which of them failed. */
function failedSources(states: HearingSources): {
  inUse: number;
  failed: string[];
} {
  const used = Object.entries(states).filter(
    ([, state]) => state === "ok" || state === "error"
  );
  return {
    inUse: used.length,
    failed: used.filter(([, state]) => state === "error").map(([name]) => name),
  };
}

function failedWhat(failed: readonly string[]): string {
  if (failed.length === 1) {
    return failed[0] === "recording" ? "recordings" : "dictations";
  }
  return "hearings";
}

export function TodayPage() {
  const now = useNowMinute();
  const { user } = useUserSettings();
  const { current } = useJurisdiction();
  const hearingsListLive = useRedesignFlag("redesign_hearings");
  // With `hearing_workspace` on a recording opens the workspace, not the old page that would send
  // it on (DIAAT-556, D18).
  const workspaceOn = useHearingWorkspace();
  const hearingHrefOf = useCallback(
    (item: HearingListItem) => hearingHref(item, workspaceOn),
    [workspaceOn]
  );
  const decisionTab = useDecisionTab();
  const { refreshMetadata } = useTranscripts();
  const { items, loading, sources, refresh } = useHearingList();

  // The transcripts provider refreshes on mount and when the tab becomes
  // visible, not when a judge lands here, so a dictation submitted a moment ago
  // could be missing from Open hearings. Once on landing. (The recordings
  // source fetches itself when it mounts: that is its once.)
  const refreshedOnLanding = useRef(false);
  useEffect(() => {
    if (refreshedOnLanding.current) return;
    refreshedOnLanding.current = true;
    void refreshMetadata();
  }, [refreshMetadata]);

  const name = user?.email ? getFullNameFromEmail(user.email) : "";
  const open = useMemo(() => openHearings(items), [items]);
  // A decision in draft (summary API, D29): only where its tab exists (`decision_tab` with the
  // workspace), else the card stays the dictation draft's.
  const decisionDraft = useMemo(
    () => (decisionTab && workspaceOn ? decisionDraftItem(items) : null),
    [decisionTab, workspaceOn, items]
  );
  const decisionHref = useCallback(
    (item: HearingListItem) => hearingHrefFor(workspaceOn, item.id, "decision"),
    [workspaceOn]
  );
  const { inUse, failed } = failedSources(sources);
  const everythingFailed = inUse > 0 && failed.length === inUse;
  const links = {
    hearingsListLive,
    workspaceOn,
    dictationListed:
      sources.dictation === "ok" || sources.dictation === "error",
  };

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6">
      <header className="mb-6">
        <p className="mb-1 text-sm font-medium uppercase tracking-wide text-muted-foreground">
          {todayEyebrow(now, current?.name ?? "")}
        </p>
        <h1 className="text-3xl font-bold tracking-tight">
          {greetingHeading(now, name)}
        </h1>
      </header>

      <ResumeCard decisionDraft={decisionDraft} decisionHref={decisionHref} />
      <StartActions />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-3">
          {loading ? (
            <LoadingHearings />
          ) : everythingFailed ? (
            <section aria-labelledby="open-h">
              <h2 id="open-h" className="mb-3 text-base font-semibold">
                Your open hearings
              </h2>
              <CouldNotLoad what="hearings" onTryAgain={() => void refresh()} />
            </section>
          ) : (
            <>
              {failed.length > 0 ? (
                <CouldNotLoad
                  what={failedWhat(failed)}
                  onTryAgain={() => void refresh()}
                />
              ) : null}
              <OpenHearingsCard
                open={open}
                total={items.length}
                links={links}
              />
            </>
          )}
        </div>
        {/* Always mounted, so the completion announcement keeps what it saw
            while the list reloads. */}
        <TodayCards items={items} hearingHref={hearingHrefOf} />
      </div>
    </div>
  );
}

export default TodayPage;

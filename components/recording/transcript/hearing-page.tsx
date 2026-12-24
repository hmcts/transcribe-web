"use client";

import { useCallback, useEffect, useState } from "react";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import { JobNotFound } from "@/components/recording/transcript/job-not-found";
import { CutoverStatus } from "@/components/workspace/cutover-status";
import { useCutoverRedirect } from "@/hooks/use-cutover-redirect";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { hearingPath } from "@/lib/recording/routes";
import type { Hearing } from "@/lib/recording/types";

// Not `aria-busy`: that on a live region, or on an ancestor of one, holds its announcements back.
// The status is on the page empty and given its words after mount (WCAG 4.1.3).
function LoadingRecording() {
  const said = useStatusAfterMount("Loading the recording...");
  return (
    <div className="min-h-screen flex items-center justify-center">
      <p role="status" className="text-muted-foreground">
        {said}
      </p>
    </div>
  );
}

type LoadState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "ready"; hearing: Hearing };

/**
 * A hearing's page, loaded in the browser (DIAAT-334): asked for in the tab's
 * own jurisdiction, so a hearing of another, even from a shared or bookmarked
 * link, is never shown. (The server, which has no tab, cannot know which to
 * ask in.) The id in the page's URL is the hearing's (DIAAT-428): for a
 * recording from before hearings, its own. It is loaded without transcripts:
 * the view loads the day it shows (DIAAT-457).
 *
 * DIAAT-556, D18, SD-23: with `hearing_workspace` on at the first read of the flags the visitor
 * goes to the hearing's workspace (`/hearing/<id>/transcript`) and none of this page is drawn or
 * loaded; the hearing is not requested until the flags have been read and the page is staying (the
 * request makes a transcript.view audit row); with it off nothing changes, and a flag that changes while the page is open moves
 * nothing. This page holds no work of its own, so nothing is kept back from the redirect.
 */
export function HearingPage({ hearingId }: { hearingId: string }) {
  const { phase, redirecting } = useCutoverRedirect({
    to: hearingPath(hearingId, "transcript"),
  });
  if (redirecting) return <CutoverStatus label="Opening the recording..." />;
  // Not fetched until the cutover has been decided and the page is staying: the hearing's
  // request writes a transcript.view audit row, so a page that is about to redirect (or has not
  // yet had the first flag read) must not make it (parity risk 9). The old page's own loading
  // line stands in meanwhile, which is what it shows while it loads.
  if (phase !== "staying") return <LoadingRecording />;
  return <LegacyHearingPage hearingId={hearingId} />;
}

function LegacyHearingPage({ hearingId }: { hearingId: string }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const response = await recordingFetch(
        apiPath(`/api/hearings/${hearingId}?transcripts=false`),
        { cache: "no-store" }
      );
      if (response.status === 404) {
        setState({ kind: "missing" });
        return;
      }
      if (!response.ok) {
        setState({ kind: "failed" });
        return;
      }
      const body = await response.json();
      const hearing = body.hearing as Hearing;
      setState(
        hearing.days.length > 0
          ? { kind: "ready", hearing }
          : { kind: "missing" }
      );
    } catch {
      setState({ kind: "failed" });
    }
  }, [hearingId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === "missing") return <JobNotFound />;
  if (state.kind === "failed") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <h1 className="text-2xl font-bold">
          This recording could not be loaded
        </h1>
        <p className="text-muted-foreground">
          Check your connection, then try again.
        </p>
        <button
          type="button"
          className="rounded-md border px-4 py-2"
          onClick={() => void load()}
        >
          Try again
        </button>
      </div>
    );
  }
  if (state.kind === "loading") {
    return <LoadingRecording />;
  }
  return <HearingDetailView initialHearing={state.hearing} />;
}

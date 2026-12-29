"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useHearingHref } from "@/hooks/use-hearing-href";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useReferenceLabel } from "@/lib/hearings/labels";
import { HEARINGS_HREF } from "@/lib/hearings/routes";
import type { TranscriptionJob } from "@/lib/recording/types";
import { toast } from "@/lib/toast";
import {
  useMultiDayHearings,
  useRedesignFlag,
} from "@/providers/runtime-flags";
import { MatchCard } from "./match-card";
import { useSmartMatch } from "./use-smart-match";
import { useTargetHearing } from "./use-target-hearing";

// DIAAT-560b: Add a recording (P:3092-3190 `views.upload`) at
// /hearings/add-recording, or /hearings/add-recording?hearing=<id> for a
// further day of that hearing. It hosts the live `AudioUpload` in its page
// variant: what is refused and when, the upload reference, the follow-up after
// a lost answer and the leave guard are that component's, not reimplemented here.
// Behind `redesign_add_recording` (add-recording-gate.tsx).

const NARROW = "mx-auto w-full max-w-[720px] px-4 py-8 sm:px-6";

function Breadcrumb({ href, label }: { href: string; label: string }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-2">
      <p className="text-sm font-medium">
        <Link
          href={href}
          className="inline-flex min-h-6 items-center text-primary underline underline-offset-2"
        >
          {label}
        </Link>
      </p>
    </nav>
  );
}

function Heading() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Add a recording</h1>
      <p className="mb-6 mt-2 text-muted-foreground">
        We&rsquo;ll transcribe it, work out who&rsquo;s speaking and add it to
        the hearing.
      </p>
    </>
  );
}

export function AddRecordingPage({ hearingId }: { hearingId?: string }) {
  const router = useRouter();
  // The hearing's workspace with `hearing_workspace` on, else its old page: no redirect hop.
  const hearingHref = useHearingHref();
  const multiDayHearings = useMultiDayHearings();
  const hearingRecords = useRedesignFlag("hearing_records");
  const referenceLabel = useReferenceLabel();
  const target = useTargetHearing(hearingId ?? null);
  const [busy, setBusy] = useState(false);
  // What the smart match reads: the reference typed, the file chosen.
  const [details, setDetails] = useState<{
    file: File | null;
    caseReference: string;
  }>({ file: null, caseReference: "" });

  // DIAAT-560c, D5: offered only for a new hearing. A hearing with recordings
  // needs the multi-day flag (a second day needs it); one with no recording yet
  // does not. Nothing is chosen for the judge.
  const smartMatch = useSmartMatch({
    enabled: !hearingId,
    hearingRecords,
    multiDay: multiDayHearings,
    file: details.file,
    reference: details.caseReference,
  });
  const { refusal } = smartMatch;
  const beforeSend = useCallback(() => refusal(), [refusal]);

  // DIAAT-332: a jurisdiction switch reloads the tab, which would cancel an upload in progress.
  useJurisdictionSwitchGuard({ busy, unsaved: false });

  const onDetailsChange = useCallback(
    (next: { file: File | null; caseReference: string }) =>
      setDetails((current) =>
        current.file === next.file &&
        current.caseReference === next.caseReference
          ? current
          : { file: next.file, caseReference: next.caseReference }
      ),
    []
  );

  // The recording lands on the hearing, not on a table (S-2.7).
  const onUploaded = useCallback(
    async (job: TranscriptionJob, file: File) => {
      toast.success(`"${file.name}" submitted for transcription`);
      router.push(hearingHref(job.hearingId ?? job.id));
    },
    [router, hearingHref]
  );

  if (target.kind === "loading") {
    return (
      <div className={NARROW}>
        <p role="status" className="sr-only">
          Loading the hearing
        </p>
        <Skeleton
          aria-hidden="true"
          className="h-10 w-72 motion-reduce:animate-none"
        />
      </div>
    );
  }

  if (target.kind === "missing" || target.kind === "failed") {
    const missing = target.kind === "missing";
    return (
      <div className={NARROW}>
        <Breadcrumb href={HEARINGS_HREF} label="Hearings" />
        <Heading />
        <div role="alert" className="space-y-2">
          <h2 className="text-lg font-semibold">
            {missing
              ? "We can’t find that hearing"
              : "We couldn’t load that hearing"}
          </h2>
          <p className="text-muted-foreground">
            {missing
              ? "It may have been deleted, or you may not have access to it in this jurisdiction."
              : "Check your connection, then try again."}
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          {target.kind === "failed" ? (
            <Button type="button" onClick={target.retry}>
              Try again
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link href={HEARINGS_HREF}>Back to Hearings</Link>
          </Button>
        </div>
      </div>
    );
  }

  const hearing = target.kind === "ready" ? target : null;
  const backHref = hearing ? hearingHref(hearing.id) : HEARINGS_HREF;

  return (
    <div className={NARROW}>
      <Breadcrumb
        href={backHref}
        label={hearing ? hearing.reference || "Hearing" : "Hearings"}
      />
      <Heading />
      <AudioUpload
        variant="page"
        hearingId={hearing?.id ?? smartMatch.hearingId}
        initialCaseReference={hearing?.reference}
        targetReference={hearing?.reference}
        referenceLabel={referenceLabel}
        askCaseReference
        askHearingDate={multiDayHearings}
        submitLabel="Upload and transcribe"
        cancelHref={backHref}
        onUploaded={onUploaded}
        onBusyChange={setBusy}
        onDetailsChange={onDetailsChange}
        beforeSend={beforeSend}
        choiceVersion={smartMatch.choiceVersion}
        detailsExtra={
          hearing
            ? null
            : ({ choiceErrorId }) => (
                <MatchCard match={smartMatch} errorId={choiceErrorId} />
              )
        }
      />
    </div>
  );
}

/** The page: the hearing to add to is `?hearing=<id>`, none for a new one. */
export function AddRecordingRoute() {
  const hearing = useSearchParams()?.get("hearing") || undefined;
  // Keyed, so a different hearing in the address starts the page afresh.
  return <AddRecordingPage key={hearing ?? "new"} hearingId={hearing} />;
}

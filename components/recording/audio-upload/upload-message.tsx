"use client";

import Link from "next/link";
import type { RefObject } from "react";
import { SUPPORT_EMAIL } from "@/components/help/contact-support";
import { Button } from "@/components/recording/ui/button";
import { jobPath } from "@/lib/recording/routes";
import type { TranscriptionJob } from "@/lib/recording/types";
import {
  NO_ANSWER,
  shortReference,
  spokenReference,
  type UploadFailure,
} from "@/lib/recording/upload-failure";
import { cn } from "@/lib/recording/utils";

/**
 * DIAAT-460: what became of the last upload, shown in the form until it is
 * dismissed or another file is chosen. After no answer, the page checks
 * whether the recording arrived anyway (`checking`), and says what it found.
 */
export type UploadOutcome =
  | { state: "failed"; failure: UploadFailure; reference?: string }
  | { state: "checking"; reference: string; file: File }
  | { state: "not_arrived"; reference: string }
  | { state: "check_failed"; reference: string }
  | { state: "arrived"; job: TranscriptionJob };

interface UploadMessageProps {
  outcome: UploadOutcome;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onRetry: () => void;
  onDismiss: () => void;
}

function SupportLine({ lead, reference }: { lead: string; reference: string }) {
  return (
    <p>
      {lead} email{" "}
      <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
        {SUPPORT_EMAIL}
      </a>{" "}
      and quote reference{" "}
      <span aria-hidden="true" className="font-mono font-semibold">
        {shortReference(reference)}
      </span>
      <span className="sr-only">{spokenReference(reference)}</span>.
    </p>
  );
}

export function UploadMessage({
  outcome,
  headingRef,
  onRetry,
  onDismiss,
}: UploadMessageProps) {
  let title: string;
  let body: React.ReactNode;
  let retry = false;
  let dismiss = true;
  switch (outcome.state) {
    case "failed": {
      const { failure, reference } = outcome;
      title = failure.title;
      retry = failure.retry;
      body = (
        <>
          <p>{failure.message}</p>
          {failure.showReference && reference && (
            <SupportLine lead="If it keeps happening," reference={reference} />
          )}
        </>
      );
      break;
    }
    case "checking":
      title = NO_ANSWER.title;
      dismiss = false;
      body = <p>{NO_ANSWER.message}</p>;
      break;
    case "not_arrived":
      title = "The recording has not been added";
      retry = true;
      body = (
        <>
          <p>Try again.</p>
          <SupportLine
            lead="If it happens again,"
            reference={outcome.reference}
          />
        </>
      );
      break;
    case "check_failed":
      title = "We couldn't check whether your recording arrived";
      retry = true;
      body = (
        <>
          <p>Look in your recordings list before trying again.</p>
          <SupportLine
            lead="If it keeps happening,"
            reference={outcome.reference}
          />
        </>
      );
      break;
    case "arrived":
      title = "Your recording was added after all";
      body = (
        <p>
          You don&rsquo;t need to upload it again.{" "}
          <Link href={jobPath(outcome.job.id)} className="underline">
            Open the recording
          </Link>
        </p>
      );
      break;
  }
  const arrived = outcome.state === "arrived";
  return (
    <div
      role={arrived ? "status" : "alert"}
      className={cn(
        "space-y-2 rounded-md border p-4 text-sm",
        arrived
          ? "border-primary/50 bg-primary/5"
          : "border-destructive/50 bg-destructive/5"
      )}
    >
      <h3
        ref={headingRef}
        tabIndex={-1}
        className={cn(
          "font-semibold focus:outline-none",
          !arrived && "text-destructive dark:text-red-400"
        )}
      >
        {title}
      </h3>
      {body}
      {(retry || dismiss) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {retry && (
            <Button type="button" size="sm" onClick={onRetry}>
              Try again
            </Button>
          )}
          {dismiss && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onDismiss}
            >
              Dismiss
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

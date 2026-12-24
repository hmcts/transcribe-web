"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import {
  type NameProblem,
  PreferredNameForm,
} from "@/components/account/preferred-name-form";
import { Button } from "@/components/ui/button";
import { ErrorSummary } from "@/components/ui/error-summary";
import { usePageTitle } from "@/hooks/use-page-title";
import {
  judgeDisplayName,
  judgeNameFromEmail,
  savedJudgeName,
} from "@/lib/judge-name";
import { useUserSettings } from "@/providers/user-settings";

/** Read-only: the name in use now, or the one used until they save one. */
function NameNow({ user }: { user: Parameters<typeof savedJudgeName>[0] }) {
  const saved = savedJudgeName(user);
  const fromAccount = judgeNameFromEmail(user);
  if (!saved && !fromAccount) return null;
  return (
    <p data-testid="name-now" className="text-sm text-muted-foreground">
      {saved ? (
        <>
          Now: <b>{saved}</b>.
        </>
      ) : (
        <>
          Until you save one, we use the name on your account:{" "}
          <b>{fromAccount}</b>.
        </>
      )}
    </p>
  );
}

/** Your details: how the judge's name appears on hearing documents. */
export default function YourDetailsPage() {
  const { user, loading } = useUserSettings();
  const [problem, setProblem] = useState<NameProblem | null>(null);
  // A second Save that is still wrong takes the summary's focus again.
  const [attempt, setAttempt] = useState(0);
  const onProblemChange = useCallback((next: NameProblem | null) => {
    setProblem(next);
    if (next) setAttempt((n) => n + 1);
  }, []);
  usePageTitle("Your details", { error: problem !== null });

  return (
    // The layout supplies the one <main id="main-content"> and the skip link.
    <div className="mx-auto w-full max-w-[640px] space-y-6 px-4 pt-8 sm:px-6">
      {/* TODO(shell): drop this link when the shell and breadcrumb carry the way home (spec: kept while the shell has none). */}
      <Button variant="link" asChild className="h-auto p-0">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to home
        </Link>
      </Button>
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Your details</h1>
        <p className="text-muted-foreground">
          How you appear on the documents BenchNotes makes for you.
        </p>
      </div>
      <ErrorSummary
        errors={
          problem ? [{ id: problem.fieldId, message: problem.message }] : []
        }
        focusKey={attempt}
        className="mb-0"
      />
      {user ? (
        <div className="rounded-lg border bg-card p-6 text-card-foreground shadow-sm">
          <PreferredNameForm
            // Started again for another user (another tab signed in as someone else).
            key={user.id ?? user.email}
            initial={judgeDisplayName(user)}
            submitLabel="Save"
            onProblemChange={onProblemChange}
            status={<NameNow user={user} />}
          />
          {/* TODO(product owner, API owner): "Use the name on my account" is not built: a reset
              sets preferred_name to null, which also brings back the first-use question
              (BD-content-10-2). */}
        </div>
      ) : !loading ? (
        <p role="alert" className="text-destructive">
          Your details could not be loaded. Reload the page to try again.
        </p>
      ) : (
        <div className="flex justify-center py-8" role="status">
          <Loader2
            className="h-6 w-6 animate-spin text-muted-foreground"
            aria-hidden
          />
          <span className="sr-only">Loading your details</span>
        </div>
      )}
    </div>
  );
}

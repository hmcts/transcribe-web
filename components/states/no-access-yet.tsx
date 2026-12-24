"use client";

import {
  AccessRequests,
  CHECK_FAILED_MESSAGE,
  type CheckAgainResult,
} from "@/components/access/access-requests";
import { StateText } from "@/components/states/state-panel";
import { usePageTitle } from "@/hooks/use-page-title";
import type { MeResponse } from "@/lib/access/types";
import { toast } from "@/lib/toast";

/**
 * No access yet (DIAAT-565a, P:4767): a signed-in user with no role. The live request form
 * (`AccessRequests`: Send request, Withdraw, Check again) stays under the text; content-8
 * refactors it. The prototype's "we'll email you" is not said: email depends on DIAAT-401
 * (D44, D39).
 */
export function NoAccessYet({
  me,
  checkAgain,
}: {
  me: MeResponse;
  /** Mint a fresh token now: a decision may have given the user access. */
  checkAgain: () => Promise<MeResponse | null>;
}) {
  usePageTitle("You don’t have access yet");

  const check = async (): Promise<CheckAgainResult> => {
    const next = await checkAgain();
    if (!next) {
      // The form says it on the page too (D24).
      toast.error(CHECK_FAILED_MESSAGE);
      return "failed";
    }
    if (next.status === "no_access") {
      // The form says it too, on the page: a toast's words must also be there (D24).
      toast.message("Nothing has changed yet.");
      return "unchanged";
    }
    return "changed";
  };

  return (
    <div
      data-slot="state-panel"
      className="mx-auto flex max-w-2xl flex-col gap-8 py-8"
    >
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          {"You don’t have access to BenchNotes yet"}
        </h1>
        <StateText>
          Ask for a role in the jurisdiction you work in. An administrator of
          that jurisdiction will decide.
        </StateText>
      </section>
      <AccessRequests initial={me.pending_requests} onCheckAgain={check} />
    </div>
  );
}

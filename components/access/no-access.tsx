"use client";

import {
  AccessRequests,
  type CheckAgainResult,
} from "@/components/access/access-requests";
import { NoAccessYet } from "@/components/states/no-access-yet";
import type { MeResponse } from "@/lib/access/types";
import { toast } from "@/lib/toast";

/**
 * Shown, and nothing else, to a signed-in user with no role (DIAAT-384,
 * DIAAT-396): ask for a jurisdiction and Judge and/or Legal text manager in it,
 * then see "request pending" with the requests and their outcome. Pending ones
 * can be withdrawn. An administrator of that jurisdiction decides.
 *
 * With `redesign` (the `redesign_shell` flag, read by the caller: this screen is drawn
 * before there is a flag provider) it is the new screen, `NoAccessYet` (components/states).
 * Without it, today's words exactly.
 */
export function NoAccess({
  me,
  checkAgain,
  redesign = false,
}: {
  me: MeResponse;
  redesign?: boolean;
  /** Mint a fresh token now: a decision may have given the user access. */
  checkAgain: () => Promise<MeResponse | null>;
}) {
  if (redesign) return <NoAccessYet me={me} checkAgain={checkAgain} />;

  const check = async (): Promise<CheckAgainResult> => {
    const next = await checkAgain();
    if (!next) {
      toast.error("Could not check just now. Try again.");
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
    <div className="mx-auto flex max-w-2xl flex-col gap-8 py-8">
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold">
          {"You don't have access to BenchNotes yet"}
        </h1>
        <p className="text-lg text-muted-foreground">
          Ask for a role in the jurisdiction you work in. An administrator of
          that jurisdiction will decide.
        </p>
      </section>
      <AccessRequests initial={me.pending_requests} onCheckAgain={check} />
    </div>
  );
}

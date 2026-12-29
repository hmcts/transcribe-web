"use client";

import {
  CHECK_FAILED_MESSAGE,
  type CheckAgainResult,
  EarlierRequests,
  PendingRequests,
  RequestForm,
  useAccessRequests,
} from "@/components/access/access-requests";
import { LeaveJurisdiction } from "@/components/access/leave-jurisdiction";
import { RolesTable } from "@/components/access/roles-table";
import { type Assignment, assignmentKey } from "@/lib/access/types";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";

const sameRoles = (a: Assignment[], b: Assignment[]) => {
  const keys = (list: Assignment[]) =>
    list
      .map(assignmentKey)
      .sort((a, b) => a.localeCompare(b))
      .join("|");
  return keys(a) === keys(b);
};

/**
 * Your access (prototype `views.account`): what the user can do, and where; asking for more;
 * and what became of earlier requests. The roles table reads the access provider, so a
 * successful Check again changes it in place, with no reload.
 *
 * Leaving a jurisdiction is a danger zone of its own, below everything here (content-9).
 */
export function YourAccess() {
  const { me, assignments, can, checkAgain } = useAccess();
  const list = useAccessRequests(me?.pending_requests ?? []);

  // The session's token renews by itself, but this tab's roles are only read again when
  // asked: Check again mints now, and the table and the switcher follow.
  const check = async (): Promise<CheckAgainResult> => {
    const before = assignments;
    const next = await checkAgain();
    if (!next) {
      // The form says it on the page too (D24).
      toast.error(CHECK_FAILED_MESSAGE);
      return "failed";
    }
    return sameRoles(before, next.assignments) ? "unchanged" : "changed";
  };

  return (
    // The layout supplies the one <main> and its skip-link target.
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 pt-8 pb-12 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Your access</h1>
        <p className="text-muted-foreground">
          What you can do in BenchNotes, and where.
        </p>
      </div>
      <RolesTable assignments={assignments} />
      {/* The same rule as the live guard: a system administrator with no jurisdiction cannot ask. */}
      {can("access.request") && (
        <RequestForm
          held={assignments}
          onSent={list.afterSend}
          onCheckAgain={list.checkThenReload(check)}
        />
      )}
      <PendingRequests
        requests={list.pending}
        onWithdraw={list.withdraw}
        busy={list.withdrawing}
        failure={list.withdrawFailure}
      />
      <EarlierRequests requests={list.decided} />
      {/* Last, so it is never next to Ask for access, Check again or Sign out (AC-X13). */}
      <LeaveJurisdiction />
    </div>
  );
}

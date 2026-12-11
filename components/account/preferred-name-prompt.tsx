"use client";

import { useState } from "react";
import { PreferredNameForm } from "@/components/account/preferred-name-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { judgeNameFromEmail } from "@/lib/judge-name";
import { useUserSettings } from "@/providers/user-settings";

/** "Not now" holds for this browser session, for that user only (someone else
 * signing in on it is still asked). */
function notNowKey(userId: string): string {
  return `benchnotes.preferred-name.not-now.${userId}`;
}

function saidNotNow(userId: string): boolean {
  try {
    return window.sessionStorage.getItem(notNowKey(userId)) === "1";
  } catch {
    return false;
  }
}

/**
 * The first time a judge records, how they want their name on hearing documents.
 * Asked only when the API says they have not set it (`preferred_name: null`); an
 * API that does not know the setting is never asked about it.
 */
export function PreferredNamePrompt() {
  const { user } = useUserSettings();
  const userId = user?.id ? String(user.id) : user?.email ?? "";
  // Closed for this user (answered or put off); another user is asked afresh.
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const open =
    user?.preferred_name === null &&
    closedFor !== userId &&
    !saidNotNow(userId);

  function notNow() {
    try {
      window.sessionStorage.setItem(notNowKey(userId), "1");
    } catch {
      // Without storage it is asked again on the next page: still not in the way now.
    }
    setClosedFor(userId);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && notNow()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>How should your name appear?</DialogTitle>
          <DialogDescription>
            BenchNotes fills it in on Hearing Details and uses it in your
            transcript. You can change it later in Your details.
          </DialogDescription>
        </DialogHeader>
        <PreferredNameForm
          // Started again for another user signed in meanwhile: never their name.
          key={userId}
          initial={judgeNameFromEmail(user)}
          submitLabel="Save my name"
          onSaved={() => setClosedFor(userId)}
          secondary={
            <Button type="button" variant="ghost" onClick={notNow}>
              Not now
            </Button>
          }
        />
      </DialogContent>
    </Dialog>
  );
}

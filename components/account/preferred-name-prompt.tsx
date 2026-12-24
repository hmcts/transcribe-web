"use client";

import { useEffect, useState } from "react";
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

/** Whether the judge is in the middle of typing something (a question in Ask, a note). */
function isTyping(): boolean {
  return Boolean(
    document.activeElement?.closest(
      'textarea, input:not([type="checkbox"], [type="radio"], [type="button"]), [contenteditable="true"]'
    )
  );
}

/**
 * The first time a judge records, how they want their name on hearing documents.
 * Asked only when the API says they have not set it (`preferred_name: null`); an
 * API that does not know the setting is never asked about it.
 *
 * Never opened over somebody typing: it takes the focus, so the rest of their words would go in
 * its box and Enter would save them as the judge's name. It waits for the next `place` instead.
 */
export function PreferredNamePrompt({
  place = "",
}: {
  /** The tab on show, where the page has them: put off by typing, it is asked on the next one. */
  place?: string;
}) {
  const { user } = useUserSettings();
  const userId = user?.id ? String(user.id) : (user?.email ?? "");
  // Closed for this user (answered or put off); another user is asked afresh.
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const due =
    user?.preferred_name === null &&
    closedFor !== userId &&
    !saidNotNow(userId);
  // Settled once for each place, as it becomes due there.
  const [settled, setSettled] = useState<{ place: string; ask: boolean }>();
  useEffect(() => {
    setSettled((now) => {
      if (!due) return undefined;
      return now?.place === place ? now : { place, ask: !isTyping() };
    });
  }, [due, place]);
  const open = due && settled?.ask === true;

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

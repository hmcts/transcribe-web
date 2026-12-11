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

/** Asked once per browser session until they answer: "Not now" asks again next time. */
const NOT_NOW_KEY = "benchnotes.preferred-name.not-now";

function saidNotNow(): boolean {
  try {
    return window.sessionStorage.getItem(NOT_NOW_KEY) === "1";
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
  const [closed, setClosed] = useState(saidNotNow);
  const open = !closed && user?.preferred_name === null;

  function notNow() {
    try {
      window.sessionStorage.setItem(NOT_NOW_KEY, "1");
    } catch {
      // Without storage it is asked again on the next page: still not in the way now.
    }
    setClosed(true);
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
          initial={judgeNameFromEmail(user)}
          submitLabel="Save my name"
          onSaved={() => setClosed(true)}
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

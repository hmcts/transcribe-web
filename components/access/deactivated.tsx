"use client";

import { AccountDeactivated } from "@/components/states/deactivated";

/**
 * Shown, and nothing else, when the API says the account has been deactivated
 * (403 `user_deactivated`, DIAAT-383): nothing can be done in BenchNotes until an
 * administrator reactivates it, so the page says so (its shell has Sign out).
 *
 * With `redesign` (the `redesign_shell` flag, read by the caller: this screen is drawn
 * before there is a flag provider) it is the new screen, `AccountDeactivated`
 * (components/states). Without it, today's words exactly.
 */
export function Deactivated({ redesign = false }: { redesign?: boolean }) {
  if (redesign) return <AccountDeactivated />;
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">Your account has been deactivated</h1>
      <p className="text-muted-foreground">
        You cannot use BenchNotes while it is deactivated. Ask a BenchNotes
        administrator to reactivate it, then sign in again (Sign out is at the top of the page).
      </p>
    </div>
  );
}

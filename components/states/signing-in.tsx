"use client";

import { StatePanel, StateText } from "@/components/states/state-panel";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";

/**
 * Signing in (DIAAT-565a, P:4765). Deployed, the shared client has already sent the browser
 * to the sign-in page, so this is only a polite status line. In local development (`local`)
 * nothing is going to redirect: the API did not accept the browser, and the screen says so
 * with Try again.
 */
export function SigningIn({
  local = false,
  onRetry,
}: {
  local?: boolean;
  onRetry?: () => void;
}) {
  usePageTitle(local ? "Not signed in" : "Signing in");
  if (!local) {
    return (
      <div
        data-slot="signing-in"
        className="mx-auto flex min-h-[50vh] w-full max-w-xl flex-col justify-center py-10"
      >
        <p role="status" className="text-muted-foreground">
          Signing you in…
        </p>
      </div>
    );
  }
  return (
    <StatePanel
      alert
      title={"You’re not signed in"}
      actions={
        onRetry ? (
          <Button type="button" onClick={onRetry}>
            Try again
          </Button>
        ) : null
      }
    >
      <StateText>
        The API did not accept this browser. Check that it is running.
      </StateText>
    </StatePanel>
  );
}

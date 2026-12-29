"use client";

import { StatePanel, StateText } from "@/components/states/state-panel";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";

/**
 * Could not load (DIAAT-565a, P:4764): `me`, the jurisdiction or the onboarding check
 * failed. Says what usually causes it and offers one action, Try again. A `role="alert"`.
 *
 * "Your work is saved." is said only when the caller passes `workSaved`: the default is
 * silence (D39), because whether work is saved depends on what was being done.
 */
export function CouldNotLoad({
  onRetry,
  workSaved = false,
}: {
  onRetry: () => void;
  workSaved?: boolean;
}) {
  usePageTitle("Couldn’t load");
  return (
    <StatePanel
      alert
      title={"BenchNotes couldn’t load"}
      actions={
        <Button type="button" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      <StateText>
        This is usually a short problem with the connection.
        {workSaved ? " Your work is saved." : ""}
      </StateText>
    </StatePanel>
  );
}

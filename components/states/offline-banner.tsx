"use client";

import { WifiOff } from "lucide-react";
import { Notice } from "@/components/ui/notice";

/**
 * "You're offline" (DIAAT-565a): the browser says it has no connection. An amber `Notice` with
 * `role="status"` (a warning, not a failure: the page may still work), shown while offline.
 *
 * It claims nothing is kept safe, and it is a hint, not proof (`navigator.onLine` is true
 * behind a captive portal): it never blocks anything. The dictation page keeps its own
 * autosave and connection alerts (`lib/autosave-alerts.ts`, `lib/record-alerts.ts`).
 *
 * TODO(design review): this state is not in the prototype or a ticket. The design owner and
 * the accessibility lead confirm the state, its wording and that a persistent banner is
 * acceptable (shell spec Section 5, item 9).
 */
/** What a screen reader is told when the connection goes (the banner itself is not announced). */
export const OFFLINE_ANNOUNCEMENT =
  "You’re offline. Changes can’t be saved until your connection is back.";

export function OfflineBanner() {
  return (
    <Notice
      variant="amber"
      icon={<WifiOff />}
      data-testid="offline-banner"
      title="You’re offline."
    >
      Changes can’t be saved until your connection is back.
    </Notice>
  );
}

import type React from "react";
import { RequireRoute } from "@/components/access/require-permission";
import { AskHearingProvider } from "@/components/workspace/ask/ask-hearing-provider";

/**
 * The hearing workspace's area (DIAAT-556). Only for a role whose permissions include it
 * (lib/access/routes.ts). The guards that belong to one kind of tab are not here: a judge in a
 * jurisdiction with no hearing recordings can still open `/hearing/current`, so
 * `HearingRecordingsOnly` and `DictationSwitchedOff` are applied by the workspace, per tab.
 *
 * The Ask state sits here, above the hearing's own layout, so it outlives a change of hearing
 * (it does nothing while `hearing_assistant` is off).
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <RequireRoute prefix="/hearing">
      <AskHearingProvider>{children}</AskHearingProvider>
    </RequireRoute>
  );
}

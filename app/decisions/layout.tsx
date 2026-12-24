import type React from "react";
import { RequireRoute } from "@/components/access/require-permission";
import { DictationSwitchedOff } from "@/components/flags/dictation-switched-off";
import { LegacyRedirect } from "@/components/shell/legacy-redirect";
import { legacyRow } from "@/lib/routes/redirects";

// DIAAT-548, D18: the row for `/decisions` in lib/routes/redirects.ts. With
// `redesign_hearings` on it goes to the Hearings list filtered to dictations
// (`router.replace`, so Back does not return here; the query and hash are
// kept); with it off, nothing changes. The redirect is here, outside the gates,
// not in the page: the route guard and the "dictation switched off" banner are
// the legacy page's, and a judge with dictation off must still reach Hearings.
const ROW = legacyRow("/decisions");

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <LegacyRedirect to={ROW.to} when={ROW.when}>
      <RequireRoute prefix="/decisions">
        <DictationSwitchedOff />
        {children}
      </RequireRoute>
    </LegacyRedirect>
  );
}

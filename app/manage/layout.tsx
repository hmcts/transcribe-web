import type React from "react";
import { RequireRoute } from "@/components/access/require-permission";
import { ManageDraftProvider } from "@/components/manage/manage-draft-context";
import { ManageFlagGate } from "@/components/manage/manage-flag-gate";
import { ManageShell } from "@/components/manage/manage-shell";

// DIAAT-564, D18: the Manage area, behind `redesign_manage`. The flag first (off, the
// address is not a page), then `admin.access` (lib/access/routes.ts); each page then asks
// for its own section's permission (lib/manage/sections.ts). Page titles follow the repo's
// pattern: the root layout adds " – BenchNotes", so each page's `metadata.title` is the
// section's name. `ManageShell` is the sidebar and the body column (manageother-4);
// `ManageDraftProvider` holds half-edited Jurisdiction and Template forms across navigation.
export default function ManageLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ManageFlagGate>
      <RequireRoute prefix="/manage">
        <ManageDraftProvider>
          <ManageShell>{children}</ManageShell>
        </ManageDraftProvider>
      </RequireRoute>
    </ManageFlagGate>
  );
}

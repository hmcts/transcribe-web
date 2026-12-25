import type React from "react";
import { RequirePermission } from "@/components/access/require-permission";
import { TemplatesProvider } from "@/components/admin/templates/template-provider";
import { TemplatesFlagGate } from "@/components/admin/templates/templates-flag-gate";
import { ManageDraftProvider } from "@/components/manage/manage-draft-context";
import { ManageShell } from "@/components/manage/manage-shell";

// DIAAT-563, D18, SD-2: the Templates pages, behind `templates_redesign`. The area's own
// guard (`/admin` asks for `admin.access`, lib/access/routes.ts) is already above this
// layout; these pages need `templates.manage` too, and a role that has the first without the
// second gets the app's "not available in your role" page. The flag is read next (off: the
// address is not a page), and the provider holds the list and the open template for every
// page below. They are a section of Manage (S-6.1), so they have its menu and its margins.
export default function TemplatesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RequirePermission anyOf={["templates.manage"]}>
      <TemplatesFlagGate>
        <ManageDraftProvider>
          <ManageShell>
            <TemplatesProvider>{children}</TemplatesProvider>
          </ManageShell>
        </ManageDraftProvider>
      </TemplatesFlagGate>
    </RequirePermission>
  );
}

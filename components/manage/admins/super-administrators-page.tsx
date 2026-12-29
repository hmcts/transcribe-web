"use client";

import { RoleHolders } from "@/components/manage/role-holders";
import { JURISDICTION_SUPER_ADMINISTRATOR } from "@/lib/access/assignable-roles";

/**
 * Manage > Super administrators (M-12, S-6.13, DIAAT-385, DIAAT-394; P:4252-4261;
 * `jurisdiction_super_admin.assign`). Who holds the global super administrator role, which
 * applies to every jurisdiction and is given to no jurisdiction in particular. The person using
 * the page may add themselves: that is how each environment gets its first one. Only the API's
 * own role lists decide who can be shown; nothing else is ever listed, and no other role is
 * named. The re-skin of the live `SuperAdministratorsPanel` (`/admin`, unchanged while
 * `redesign_manage` is off).
 */

export const SUPER_ADMINISTRATORS_SUBTITLE =
  "Who can manage every jurisdiction. They create jurisdictions, change their settings and appoint each jurisdiction’s administrators. They don’t manage users, templates or requests inside a jurisdiction. You can add yourself.";

export function SuperAdministratorsPage() {
  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight focus:outline-none"
        >
          Super administrators
        </h1>
        <p className="mt-1.5 max-w-[660px] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          {SUPER_ADMINISTRATORS_SUBTITLE}
        </p>
      </div>
      <RoleHolders
        role={JURISDICTION_SUPER_ADMINISTRATOR}
        jurisdiction={null}
        headingId="super-administrators"
        caption="Super administrators"
        noun="super administrator"
        removeDescription={() =>
          "They’ll no longer be able to manage every jurisdiction."
        }
        offerSelf
      />
    </div>
  );
}

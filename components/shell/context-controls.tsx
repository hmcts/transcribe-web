"use client";

import { JurisdictionControl } from "@/components/shell/jurisdiction-control";
import { RoleControl } from "@/components/shell/role-control";
import { RolesLine } from "@/components/shell/roles-line";
import { useContextSwitch } from "@/hooks/use-context-switch";
import { useUnionRoles } from "@/hooks/use-union-roles";
import { switcherParts } from "@/lib/access/choices";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

/**
 * The jurisdiction control and the interim role control together (shell-16-switcher-role), the
 * one place `data-slot="jurisdiction"` fills when `redesign_front_door` is on: one switching state
 * between them (while one switch is under way neither starts another), one named group, and the
 * "Switching..." message as a `role="status"` beside the controls (the live header's
 * `ContextSwitcher` showed it inline). In the Menu sheet (`stacked`) the controls sit one under
 * the other with visible labels and the message is visible; in the bar it is read, not drawn, so
 * the crowded header does not shift. The words of a failed switch are also here, in a
 * `role="alert"` line with the same visibility rule, as the error toast's words must be on the
 * page (D24, BD-shell-16-3). The group is not `aria-busy` while a switch runs: `aria-busy` on an
 * ancestor of a live region holds its announcements back, and the status is how a switch is
 * announced. The controls are `aria-disabled` meanwhile.
 *
 * With the union of roles on (DIAAT-555, D1) the role control gives way to `RolesLine`, the roles
 * the person holds here as text, and the group shows even for someone with one jurisdiction and
 * one role, so they can see what they hold.
 */
export function ContextControls({
  compact = false,
  stacked = false,
  className,
}: {
  compact?: boolean;
  stacked?: boolean;
  className?: string;
}) {
  const switcher = useContextSwitch();
  const { active, assignments } = useAccess();
  const union = useUnionRoles();
  const { showJurisdiction, showRole } = switcherParts(assignments, active);
  // Nothing to switch and one role: no empty group in the bar. Under the union the roles line
  // is something to show, so the group stays.
  if (!(showJurisdiction || (union ? active !== null : showRole))) return null;
  return (
    <div
      role="group"
      aria-label="Where and as what you are working"
      className={cn(
        stacked ? "flex flex-col gap-3" : "flex min-w-0 items-center gap-2",
        className
      )}
    >
      <JurisdictionControl
        compact={compact}
        stacked={stacked}
        switcher={switcher}
        className={stacked ? undefined : "min-w-0 shrink"}
      />
      {/* The role text is never cut: "Jurisdiction administrator" needs the room (BD-shell-11-4). */}
      <RoleControl
        stacked={stacked}
        switcher={switcher}
        className={stacked ? undefined : "shrink-0"}
      />
      <RolesLine stacked={stacked} compact={compact} />
      <span
        role="status"
        className={
          stacked ? "text-sm text-[color:var(--bn-text-2)]" : "sr-only"
        }
      >
        {switcher.switching ? "Switching..." : ""}
      </span>
      {switcher.failure && (
        <span
          role="alert"
          className={
            stacked ? "text-sm font-medium text-destructive" : "sr-only"
          }
        >
          {switcher.failure}
        </span>
      )}
    </div>
  );
}

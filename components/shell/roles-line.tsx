"use client";

import { useUnionRoles } from "@/hooks/use-union-roles";
import { switcherParts } from "@/lib/access/choices";
import { activeRolesOf, roleLabel } from "@/lib/access/types";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

/**
 * With the union of roles on (DIAAT-555, D1) the person holds every role they have in the
 * jurisdiction at once and chooses none of them, so the header says what they hold as plain
 * text: "Roles: Judge, Legal text manager". It replaces the interim role control (D23), which
 * `RoleControl` no longer draws while the flag is on.
 *
 * The roles are the API's `active_roles` (what the token authorises), else the ones the
 * assignments give for the active jurisdiction. The text is read in the bar and drawn in the
 * Menu sheet (`stacked`), where there is room; in the bar it wraps to a second line rather than being cut; `compact` (761 to 960 px, the crowded bar)
 * reads it only. In the bar the word "Roles" is visible too, so the line is not a bare list.
 * Nothing here is a control: no role is chosen, and no role name is compared (`roleLabel`
 * only makes the API's value readable).
 */
export function RolesLine({
  stacked = false,
  compact = false,
  className,
}: {
  stacked?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const union = useUnionRoles();
  const { me, active, assignments } = useAccess();
  const roles = activeRolesOf(me);
  if (!union || roles.length === 0) return null;
  // Under "All jurisdictions" the global roles are not unioned: when there are several the role
  // control chooses between them (and names the current one), so the line would say it twice.
  if (
    active?.jurisdiction === null &&
    switcherParts(assignments, active).showRole
  )
    return null;
  const text = roles.map(roleLabel).join(", ");
  const label = roles.length === 1 ? "Role: " : "Roles: ";
  return (
    <p
      data-slot="roles"
      className={cn(
        "m-0 min-w-0 text-[13px] text-[color:var(--bn-text-2)]",
        stacked && "text-sm",
        compact && !stacked && "sr-only",
        !stacked && !compact && "max-w-[16rem] leading-tight",
        className
      )}
    >
      <span
        className={
          stacked ? "font-medium text-[color:var(--bn-text)]" : undefined
        }
      >
        {label}
      </span>
      {text}
    </p>
  );
}

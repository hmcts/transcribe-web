"use client";

/* Retired by DIAAT-555 (union of roles), D23: not drawn in a jurisdiction while `union_roles` is on
   (`useUnionHere`); under "All jurisdictions" the global roles stay separate and it is still drawn;
   this code stays for the flag-off path and goes when the flag has been on everywhere. */

import { useId } from "react";
import type { ContextSwitch } from "@/hooks/use-context-switch";
import { useContextSwitch, useSwitchBlock } from "@/hooks/use-context-switch";
import { useUnionHere } from "@/hooks/use-union-roles";
import { switcherParts } from "@/lib/access/choices";
import { roleLabel } from "@/lib/access/types";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

/**
 * The interim role control (D23, DIAAT-551a, shell-16-switcher-role): a native `<select>` for
 * anyone who holds more than one role in the jurisdiction they are working in (or more than one
 * global role under "All jurisdictions"), until DIAAT-555 ships the union of roles and this is
 * retired. It is not moved to Manage: a jurisdiction administrator acting as a judge could not
 * reach it there.
 *
 * A native select is kept on purpose: master's e2e (`working-as.spec.ts`) and the live tests
 * drive `getByRole("combobox", { name: "Role" })`, and it needs no new interaction code.
 * Changing it calls `switchContext` with that pair (the same guard, save-first and reload as the
 * jurisdiction control). The label is "Role": hidden in the header, visible in the Menu sheet.
 *
 * Shown only when there is more than one role to choose from, and never with the union of
 * roles on (DIAAT-555, D1) in a jurisdiction: there a person holds all their roles at once, chooses
 * none, and the header says which they hold as text (`RolesLine`). Global roles are not unioned,
 * so under "All jurisdictions" the control stays. While a dictation is live or an
 * upload is being processed it is `aria-disabled`, refuses and says why, like the
 * jurisdiction control (the live header hid both).
 */
export function RoleControl({
  stacked = false,
  switcher,
  className,
}: {
  /** The narrow-screen Menu: the label is visible. */
  stacked?: boolean;
  /** Shared switching state from `ContextControls`; a control used alone keeps its own. */
  switcher?: ContextSwitch;
  className?: string;
}) {
  const { active, assignments } = useAccess();
  const own = useContextSwitch();
  const { switching, choose } = switcher ?? own;
  const { reason, announce } = useSwitchBlock();
  const id = useId();
  const union = useUnionHere();

  const { roles, showRole } = switcherParts(assignments, active);
  if (union || !active || !showRole) return null;

  const blocked = reason !== null;
  const refuse = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    announce();
  };

  return (
    <div className={cn(stacked && "flex flex-col gap-1", className)}>
      <label
        htmlFor={`${id}-role`}
        className={
          stacked
            ? "text-sm font-medium text-[color:var(--bn-text)]"
            : "sr-only"
        }
      >
        Role
      </label>
      <select
        id={`${id}-role`}
        value={active.role}
        aria-disabled={blocked || switching || undefined}
        aria-describedby={blocked ? `${id}-reason` : undefined}
        className={cn(
          "h-[38px] min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground shadow-sm",
          "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--bn-focus,hsl(var(--ring)))]",
          "aria-disabled:cursor-not-allowed aria-disabled:opacity-[.55]",
          stacked && "w-full"
        )}
        // A refusal opens nothing and changes nothing: the pointer, the arrow keys, Enter and
        // Space all end in the same message, and the controlled value stays where it is.
        onMouseDown={(event) => {
          if (blocked) refuse(event);
          else if (switching) event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (!["ArrowUp", "ArrowDown", "Enter", " "].includes(event.key))
            return;
          if (blocked) refuse(event);
          else if (switching) event.preventDefault();
        }}
        onChange={(event) => {
          if (blocked) {
            announce();
            return;
          }
          if (switching || event.target.value === active.role) return;
          const target = roles.find((a) => a.role === event.target.value);
          if (target) choose(target);
        }}
      >
        {roles.map((assignment) => (
          <option key={assignment.role} value={assignment.role}>
            {roleLabel(assignment.role)}
          </option>
        ))}
      </select>
      {blocked && (
        <span id={`${id}-reason`} className="sr-only">
          {reason}
        </span>
      )}
    </div>
  );
}

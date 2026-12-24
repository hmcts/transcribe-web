"use client";

import { ChevronDown, KeyRound } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { StageNote } from "@/components/access/stage-note";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FOCUS_RING } from "@/components/ui/focus";
import type { ContextSwitch } from "@/hooks/use-context-switch";
import { useContextSwitch, useSwitchBlock } from "@/hooks/use-context-switch";
import {
  type JurisdictionCard,
  pairAfterChoosingJurisdiction,
  switcherParts,
} from "@/lib/access/choices";
import { roleLabel } from "@/lib/access/types";
import { ROUTES } from "@/lib/routes";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

const ALL_LABEL = "All jurisdictions";
/** The chip's text for "All jurisdictions", which has no code of its own. */
const ALL_CODE = "ALL";

/** The code chip: 11 px, 700, accent-soft (P:203-206). Decorative: the code is in the name as text. */
function CodeChip({ card }: { card: JurisdictionCard }) {
  return (
    <span
      aria-hidden="true"
      className="rounded-[5px] bg-[color:var(--bn-accent-soft)] px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-[.04em] text-[color:var(--bn-accent-text)]"
    >
      {card.where?.code ?? ALL_CODE}
    </span>
  );
}

const rolesText = (card: JurisdictionCard) =>
  card.roles.map((a) => roleLabel(a.role)).join(" · ");

/**
 * The header's jurisdiction switcher (DIAAT-551a, S-1.2, D1, D22, shell-16-switcher-role,
 * P:203-206, 1567, 1622-1632): a button showing a code chip, the name and a chevron, that opens
 * a menu of the jurisdictions the person holds a role in. "All jurisdictions" is the last item
 * when they hold a global role (D1 point 3, DIAAT-406). The role is chosen in `RoleControl`
 * (D23), not here.
 *
 * Choosing keeps the role if it is held there, else takes the first role there (the live rule).
 * The guard framework, the save-first rule, the reload and the 409 handling stay in
 * `AccessProvider.switchContext`.
 *
 * Guards are visible (551a, P:4782): while a dictation is live or an upload is being processed
 * the button stays in place, is `aria-disabled` and described by the reason, and pressing it
 * opens nothing but says what to do. Nothing changes and nothing is lost.
 *
 * Not shown when there is nothing to switch: one jurisdiction and no global role.
 */
export function JurisdictionControl({
  compact = false,
  stacked = false,
  switcher,
  className,
}: {
  /** Only the code shows (761 to 960 px); the name stays in the accessible name. */
  compact?: boolean;
  /** The narrow-screen Menu: a full-width button with a visible label. */
  stacked?: boolean;
  /** Shared switching state from `ContextControls`; a control used alone keeps its own. */
  switcher?: ContextSwitch;
  className?: string;
}) {
  const { active, assignments, can } = useAccess();
  const own = useContextSwitch();
  const { switching, choose } = switcher ?? own;
  const { reason, announce } = useSwitchBlock();
  const [open, setOpen] = useState(false);
  const id = useId();

  const { cards, key, showJurisdiction } = switcherParts(assignments, active);
  // Nothing to switch: one jurisdiction and no global role (551a).
  if (!active || !showJurisdiction) return null;

  const current = cards.find((card) => card.key === key) ?? cards[0];
  if (!current) return null;
  const name = current.where?.name ?? ALL_LABEL;
  const blocked = reason !== null;
  const reasonId = `${id}-reason`;

  const pick = (value: string) => {
    if (value === key) return;
    const target = pairAfterChoosingJurisdiction(cards, value, active.role);
    if (target) choose(target);
  };

  return (
    <div className={cn(stacked && "flex flex-col gap-1", className)}>
      {stacked && (
        <span
          aria-hidden="true"
          className="text-sm font-medium text-[color:var(--bn-text)]"
        >
          Jurisdiction
        </span>
      )}
      <DropdownMenu
        // A refusal opens nothing: the same message for the pointer, Enter, Space and the arrow keys.
        open={open && !blocked && !switching}
        onOpenChange={(next) => {
          if (next && blocked) {
            announce();
            return;
          }
          if (next && switching) return;
          setOpen(next);
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            // "{code} {name}. Change jurisdiction" (551a). Set as a label, not pieced together
            // from hidden text, so every browser reads the same words. It starts with what is
            // shown, the chip first (so "ALL All jurisdictions", not a name with no code), and
            // then says what the button does (WCAG 2.5.3).
            aria-label={`${current.where?.code ?? ALL_CODE} ${name}. Change jurisdiction`}
            aria-disabled={blocked || switching || undefined}
            aria-describedby={blocked ? reasonId : undefined}
            className={cn(
              "inline-flex h-[34px] min-w-0 items-center gap-2 rounded-[9px] border border-[color:var(--bn-border)] bg-[color:var(--bn-surface)] px-2.5 text-[13.5px] font-[weight:560] text-[color:var(--bn-text)] hover:bg-[color:var(--bn-surface-2)]",
              "aria-disabled:cursor-not-allowed aria-disabled:opacity-[.55] aria-disabled:hover:bg-[color:var(--bn-surface)]",
              stacked && "w-full justify-start",
              FOCUS_RING
            )}
          >
            <CodeChip card={current} />
            {/* A space in the text, so the visible words read "CODE name" as the name does (2.5.3). */}
            {" "}
            {/* The chip is decorative: the accessible name (aria-label) carries the code. The live
                `JurisdictionRef` has no short name, so the full name is shown and cut with an
                ellipsis; at 761 to 960 px only the code shows and the name stays as hidden text. */}
            <span
              className={cn(
                "min-w-0 truncate",
                !stacked && "max-w-[14rem]",
                compact && !stacked && "sr-only"
              )}
            >
              {name}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="size-3.5 shrink-0 text-[color:var(--bn-text-3)]"
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-80 max-w-[calc(100vw-1rem)]"
        >
          <DropdownMenuLabel>Working in</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={key} onValueChange={pick}>
            {cards.map((card) => (
              <DropdownMenuRadioItem
                key={card.key}
                value={card.key}
                className="items-center gap-2.5 py-2"
              >
                <CodeChip card={card} />
                <span className="flex min-w-0 flex-col">
                  <span className="text-[14px]">
                    {card.where?.name ?? ALL_LABEL}
                    <StageNote stage={card.where?.stage} />
                  </span>
                  <span className="text-xs text-[color:var(--bn-text-3)]">
                    {rolesText(card)}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {can("access.request") && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href={ROUTES.yourAccess}>
                  <KeyRound aria-hidden="true" />
                  Request access to another jurisdiction
                </Link>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {blocked && (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      )}
    </div>
  );
}

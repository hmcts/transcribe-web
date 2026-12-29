"use client";

import {
  LogOut,
  MessageSquareWarning,
  UserRound,
  UserRoundPlus,
} from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { describeAssignment } from "@/components/access/choose-context";
import { RolesLine } from "@/components/shell/roles-line";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUnionHere } from "@/hooks/use-union-roles";
import {
  type Assignment,
  type JurisdictionRef,
  jurisdictionsOf,
  roleLabel,
} from "@/lib/access/types";
import { stageNote } from "@/lib/jurisdiction-api";
import { switchFailedMessage as shellSwitchFailedMessage } from "@/lib/shell/switch-reasons";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";
import { useFeedback } from "@/providers/feedback";

/** Why a switch stopped, in words, and what to do (the words live in `lib/shell/switch-reasons.ts`). */
export function switchFailedMessage(error: unknown, where: string): string {
  return shellSwitchFailedMessage(error, where);
}

/** The jurisdiction control's value for the global roles (no jurisdiction). */
export const ALL_JURISDICTIONS = "-";
export const ALL_JURISDICTIONS_LABEL = "All jurisdictions";

const whereKey = (assignment: Assignment) =>
  assignment.jurisdiction?.code ?? ALL_JURISDICTIONS;

/**
 * The jurisdictions the user holds any role in, in the order the API listed
 * them, then "All jurisdictions" if they hold a global role.
 */
export function jurisdictionChoices(
  assignments: Assignment[]
): { value: string; label: string }[] {
  const choices = jurisdictionsOf(assignments).map((j) => {
    const note = stageNote(j.stage);
    return { value: j.code, label: note ? `${j.name} (${note})` : j.name };
  });
  if (assignments.some((a) => a.jurisdiction === null)) {
    choices.push({ value: ALL_JURISDICTIONS, label: ALL_JURISDICTIONS_LABEL });
  }
  return choices;
}

/** What the compact jurisdiction control shows: the code ("All" for the global roles). */
function shortChoiceLabel(choice: { value: string }): string {
  return choice.value === ALL_JURISDICTIONS ? "All" : choice.value;
}

/** The user's roles in one jurisdiction (or, for ALL_JURISDICTIONS, their global roles). */
export function rolesIn(
  assignments: Assignment[],
  where: string
): Assignment[] {
  return assignments.filter((a) => whereKey(a) === where);
}

const SELECT_CLASS =
  "h-10 min-w-0 rounded-md border border-input bg-background px-2 text-base text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/**
 * Where and as what the user is working, for a user with a role (DIAAT-390,
 * DIAAT-406): one control picks the jurisdiction, the other the role held in it.
 * Changing the jurisdiction switches to the same role there if the user holds it,
 * else to their first role there. The account menu asks for access elsewhere,
 * leaves a jurisdiction (which drops their roles there) or signs out. The tab's
 * work is saved before any switch; if it cannot be, the tab stays where it is.
 */
export function ContextSwitcher({
  className,
  stacked = false,
  onNavigate,
  onGiveFeedback,
  withAccessMenu = true,
  compact = false,
}: {
  className?: string;
  /** Visible labels, one control under the other (the narrow-screen menu). */
  stacked?: boolean;
  /** Called when a link in the account menu is followed (the narrow-screen menu closes). */
  onNavigate?: () => void;
  /** Opens the feedback form in place of the default, which gives focus back to the account button. */
  onGiveFeedback?: () => void;
  /**
   * The "Your access" dropdown (request access, leave, feedback, sign out) and the leave
   * confirmation. The redesigned header turns it off: its avatar menu owns those (shell-12).
   */
  withAccessMenu?: boolean;
  /**
   * Narrow bar (the redesigned header between 761 and 960 px, P:932-936): the jurisdiction
   * control shows only its code, its name stays in the option's accessible name and the
   * select's title, and the role control uses a smaller type so its text still fits whole.
   */
  compact?: boolean;
}) {
  const { active, assignments, can, switchContext, leaveJurisdiction } =
    useAccess();
  const { enabled: feedbackEnabled, openFeedback } = useFeedback();
  const accessButton = useRef<HTMLButtonElement>(null);
  const feedbackChosen = useRef(false);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<JurisdictionRef | null>(null);
  // The union of roles (DIAAT-555, D1): in a jurisdiction no role to choose, the roles held are
  // text instead; global roles stay separate, so "All jurisdictions" keeps the role select.
  const union = useUnionHere();

  if (assignments.length === 0 || !active) return null;

  const here = describeAssignment(active);
  const label = `${here.where}: ${here.as}`;
  const where = whereKey(active);
  const roles = rolesIn(assignments, where);
  const choices = jurisdictionChoices(assignments);
  const whereLabel = choices.find((choice) => choice.value === where)?.label;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      // The tab is reloading: stays disabled, so a second change cannot race it.
    } catch (error) {
      toast.error(switchFailedMessage(error, label));
      setBusy(false);
    }
  };

  const chooseJurisdiction = (value: string) => {
    if (value === where) return;
    const there = rolesIn(assignments, value);
    const target = there.find((a) => a.role === active.role) ?? there[0];
    if (target) void run(() => switchContext(target));
  };

  const chooseRole = (value: string) => {
    if (value === active.role) return;
    const target = roles.find((a) => a.role === value);
    if (target) void run(() => switchContext(target));
  };

  const labelClass = stacked ? "text-sm font-medium" : "sr-only";

  return (
    <div
      role="group"
      aria-label="Where and as what you are working"
      className={cn(
        stacked ? "flex flex-col gap-2" : "flex items-center gap-2",
        className
      )}
    >
      <label htmlFor={`${id}-jurisdiction`} className={labelClass}>
        Jurisdiction
      </label>
      <select
        id={`${id}-jurisdiction`}
        className={cn(SELECT_CLASS, !stacked && "max-w-[14rem]")}
        title={compact && !stacked ? whereLabel : undefined}
        value={where}
        disabled={busy}
        onChange={(event) => chooseJurisdiction(event.target.value)}
      >
        {choices.map((choice) => (
          <option
            key={choice.value}
            value={choice.value}
            aria-label={compact && !stacked ? choice.label : undefined}
          >
            {compact && !stacked ? shortChoiceLabel(choice) : choice.label}
          </option>
        ))}
      </select>
      {union ? (
        <RolesLine stacked={stacked} compact={compact} />
      ) : (
        <>
          <label htmlFor={`${id}-role`} className={labelClass}>
            Role
          </label>
          <select
            id={`${id}-role`}
            className={cn(
              SELECT_CLASS,
              !stacked && "max-w-[12rem]",
              compact && !stacked && "text-sm"
            )}
            value={active.role}
            disabled={busy}
            onChange={(event) => chooseRole(event.target.value)}
          >
            {roles.map((assignment) => (
              <option key={assignment.role} value={assignment.role}>
                {roleLabel(assignment.role)}
              </option>
            ))}
          </select>
        </>
      )}
      {busy && (
        <span role="status" className="text-sm text-muted-foreground">
          Switching...
        </span>
      )}

      {withAccessMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={accessButton}
              variant="ghost"
              className={stacked ? "h-10 justify-start px-0" : "h-10 px-2"}
              disabled={busy}
              aria-label={`Your access: ask for more, leave a jurisdiction${feedbackEnabled ? ", give feedback" : ""} or sign out`}
              data-feedback-entry
            >
              <UserRound className="size-5" aria-hidden="true" />
              {stacked && <span className="ml-2 text-sm">Your access</span>}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-72"
            onCloseAutoFocus={(event) => {
              if (!feedbackChosen.current) return;
              feedbackChosen.current = false;
              // Opened once the menu has gone, so the menu does not take focus back from the form.
              event.preventDefault();
              if (onGiveFeedback) onGiveFeedback();
              else openFeedback(accessButton.current);
            }}
          >
            {can("access.request") && (
              <>
                <DropdownMenuItem asChild>
                  <Link href="/request-access" onClick={onNavigate}>
                    <UserRoundPlus className="mr-2 size-4" aria-hidden="true" />
                    Request access
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            {jurisdictionsOf(assignments).map((jurisdiction) => (
              <DropdownMenuItem
                key={jurisdiction.code}
                onSelect={() => setLeaving(jurisdiction)}
              >
                <LogOut className="mr-2 size-4" aria-hidden="true" />
                Leave {jurisdiction.name}
              </DropdownMenuItem>
            ))}
            {jurisdictionsOf(assignments).length > 0 && (
              <DropdownMenuSeparator />
            )}
            {feedbackEnabled && (
              <DropdownMenuItem
                onSelect={() => {
                  feedbackChosen.current = true;
                }}
              >
                <MessageSquareWarning
                  className="mr-2 size-4"
                  aria-hidden="true"
                />
                Give feedback
              </DropdownMenuItem>
            )}
            <DropdownMenuItem asChild>
              <a href="/auth/logout">Sign out</a>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {withAccessMenu && (
        <AlertDialog
          open={leaving !== null}
          onOpenChange={(open) => !open && setLeaving(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Leave {leaving?.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                You will lose every role you hold in {leaving?.name}. An
                administrator would have to add you again, or you would have to
                ask for access.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  const target = leaving;
                  setLeaving(null);
                  if (target) void run(() => leaveJurisdiction(target.code));
                }}
              >
                Leave
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

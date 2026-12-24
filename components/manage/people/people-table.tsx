"use client";

import {
  Check,
  FlaskConical,
  History,
  MoreHorizontal,
  Pencil,
  X,
} from "lucide-react";
import { useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FOCUS_RING } from "@/components/ui/focus";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
} from "@/components/ui/table";
import type { AdminAssignment, AdminUser } from "@/lib/admin-users-api";
import {
  type ChipRules,
  canRemoveAssignment,
  canTestAssignment,
  chipText,
  initialsOf,
  personLabels,
  personTitle,
  STATUS_TEXT,
  STATUS_VARIANT,
  statusOf,
} from "@/lib/manage/people";
import { cn } from "@/lib/utils";

/**
 * The People table (M-2, S-6.2; P:3977-3984): a person, their roles as chips, their
 * status, and an options menu. It only draws what it is given and reports what the person
 * chose; `PeoplePage` owns the data and calls the API.
 *
 * Every action is an optional callback and is offered only if it is given (History needs
 * `role_audit.read`; Deactivate needs `deactivateOffered` to say yes, manageother-32). The
 * menu button is left out of a row that has no entry at all. Controls name the person by
 * `personLabels`, so two people with the same name have different button names.
 */

export interface PeopleTableProps {
  users: AdminUser[];
  /** The signed-in user: their row says "(you)" and has no Deactivate. */
  myId: string | undefined;
  rules: ChipRules;
  /** The jurisdiction the page works in; its roles are shown without "in IAC". */
  activeCode: string | null;
  jurisdictionName: string | null;
  /** A change is under way: the chip buttons wait. */
  busy: boolean;
  onTester: (
    user: AdminUser,
    assignment: AdminAssignment,
    tester: boolean
  ) => void;
  onRemove: (user: AdminUser, assignment: AdminAssignment) => void;
  /** Give roles… (manageother-9 opens the drawer). */
  onGiveRoles?: (user: AdminUser) => void;
  /** History (with `role_audit.read`). */
  onHistory?: (user: AdminUser) => void;
  /** Deactivate…: offered if `onDeactivate` is given and this says yes (manageother-32 passes `canDeactivateHere`). */
  deactivateOffered?: (user: AdminUser) => boolean;
  onDeactivate?: (user: AdminUser) => void;
  /** Reactivate: no confirm (it is not destructive; BD-9). */
  onReactivate?: (user: AdminUser) => void;
  /** Gets the table's busy state for assistive technology while a page loads. */
  loading?: boolean;
}

export function PeopleTable({
  users,
  myId,
  rules,
  activeCode,
  jurisdictionName,
  busy,
  onTester,
  onRemove,
  onGiveRoles,
  onHistory,
  deactivateOffered,
  onDeactivate,
  onReactivate,
  loading,
}: PeopleTableProps) {
  // Two people with the same name get their email in the names of their buttons and list.
  const labelOf = personLabels(users);
  return (
    <div
      data-slot="people-table"
      className="overflow-hidden rounded-[var(--bn-r-lg,0.5rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))]"
    >
      <Table aria-busy={loading}>
        <TableCaption className="sr-only">
          {jurisdictionName
            ? `People in ${jurisdictionName}`
            : "People in this jurisdiction"}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Person</TableHead>
            <TableHead>Roles</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((user) => (
            <PersonRow
              key={`${user.id}:${user.email}`}
              user={user}
              label={labelOf(user)}
              isMe={user.id === myId}
              rules={rules}
              activeCode={activeCode}
              busy={busy}
              onTester={onTester}
              onRemove={onRemove}
              onGiveRoles={onGiveRoles}
              onHistory={onHistory}
              deactivateOffered={deactivateOffered}
              onDeactivate={onDeactivate}
              onReactivate={onReactivate}
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function PersonRow({
  user,
  label,
  isMe,
  rules,
  activeCode,
  busy,
  onTester,
  onRemove,
  onGiveRoles,
  onHistory,
  deactivateOffered,
  onDeactivate,
  onReactivate,
}: {
  user: AdminUser;
  /** What a screen reader calls this person in a control's name (see `personLabels`). */
  label: string;
  isMe: boolean;
  rules: ChipRules;
  activeCode: string | null;
  busy: boolean;
} & Pick<
  PeopleTableProps,
  | "onTester"
  | "onRemove"
  | "onGiveRoles"
  | "onHistory"
  | "deactivateOffered"
  | "onDeactivate"
  | "onReactivate"
>) {
  const title = personTitle(user);
  const status = statusOf(user);
  const deactivated = status === "deactivated";
  return (
    <TableRow data-person={user.id}>
      <TableRowHeader className="align-top font-normal">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            data-slot="people-avatar"
            className="grid size-[30px] shrink-0 place-items-center rounded-full border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface-2,hsl(var(--muted)))] text-[11px] font-bold text-[color:var(--bn-text-2,hsl(var(--foreground)))]"
          >
            {initialsOf(user)}
          </span>
          <div className="min-w-0">
            <div className="font-semibold">
              {title}
              {isMe ? (
                <span className="ml-1 font-normal text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                  (you)
                </span>
              ) : null}
            </div>
            {user.name?.trim() ? (
              <div className="break-all text-[12.5px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                {user.email}
              </div>
            ) : null}
          </div>
        </div>
      </TableRowHeader>
      <TableCell className="align-top">
        {user.assignments.length === 0 ? (
          <span className="text-sm text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
            No roles
          </span>
        ) : (
          <ul
            aria-label={`Roles of ${label}`}
            className="m-0 flex list-none flex-wrap gap-1.5 p-0"
          >
            {user.assignments.map((assignment) => (
              <RoleChip
                key={assignment.id}
                person={label}
                assignment={assignment}
                text={chipText(assignment, activeCode)}
                // A deactivated person's roles are kept and not edited from here.
                removable={
                  !deactivated && canRemoveAssignment(assignment, rules)
                }
                testable={!deactivated && canTestAssignment(assignment, rules)}
                busy={busy}
                onTester={(on) => onTester(user, assignment, on)}
                onRemove={() => onRemove(user, assignment)}
              />
            ))}
          </ul>
        )}
      </TableCell>
      <TableCell className="align-top">
        <Badge as="span" dot variant={STATUS_VARIANT[status]}>
          {STATUS_TEXT[status]}
        </Badge>
      </TableCell>
      <TableCell className="text-right align-top">
        <OptionsMenu
          user={user}
          label={label}
          isMe={isMe}
          status={status}
          onGiveRoles={onGiveRoles}
          onHistory={onHistory}
          deactivateOffered={deactivateOffered}
          onDeactivate={onDeactivate}
          onReactivate={onReactivate}
        />
      </TableCell>
    </TableRow>
  );
}

const CHIP_BUTTON = cn(
  "inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-transparent text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))] hover:bg-[color:var(--bn-surface-2,hsl(var(--muted)))] disabled:opacity-50",
  FOCUS_RING,
  "[&_svg]:size-3"
);

function RoleChip({
  person,
  assignment,
  text,
  removable,
  testable,
  busy,
  onTester,
  onRemove,
}: {
  person: string;
  assignment: AdminAssignment;
  text: string;
  removable: boolean;
  testable: boolean;
  busy: boolean;
  onTester: (on: boolean) => void;
  onRemove: () => void;
}) {
  const tester = assignment.tester === true;
  return (
    <li
      data-assignment={assignment.id}
      className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] py-[3px] pl-[9px] pr-1 text-[12.5px] text-[color:var(--bn-text-2,hsl(var(--foreground)))]"
    >
      <span>{text}</span>
      {tester ? (
        <Badge
          as="span"
          variant="blue"
          className="h-[18px] px-1.5 py-0 text-[10.5px]"
        >
          Test group
        </Badge>
      ) : null}
      {testable ? (
        <button
          type="button"
          className={cn(
            CHIP_BUTTON,
            tester && "text-[color:var(--bn-accent-text,hsl(var(--primary)))]"
          )}
          // One name whichever way it is set (the pressed state says which), not a name
          // that flips with it; the title says what pressing does.
          aria-pressed={tester}
          aria-label={`Test group: ${text} of ${person}`}
          title={
            tester
              ? `Take ${text} of ${person} out of the test group`
              : `Put ${text} of ${person} in the test group`
          }
          disabled={busy}
          onClick={() => onTester(!tester)}
        >
          <FlaskConical aria-hidden="true" />
        </button>
      ) : null}
      {removable ? (
        <button
          type="button"
          className={CHIP_BUTTON}
          aria-label={`Remove ${text} from ${person}`}
          disabled={busy}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}

function OptionsMenu({
  user,
  label,
  isMe,
  status,
  onGiveRoles,
  onHistory,
  deactivateOffered,
  onDeactivate,
  onReactivate,
}: {
  user: AdminUser;
  label: string;
  isMe: boolean;
  status: ReturnType<typeof statusOf>;
} & Pick<
  PeopleTableProps,
  | "onGiveRoles"
  | "onHistory"
  | "deactivateOffered"
  | "onDeactivate"
  | "onReactivate"
>) {
  // What to do once the menu has closed and given focus back, for an entry that moves
  // focus somewhere itself (opening a form). Radix returns focus to the button otherwise.
  const after = useRef<(() => void) | null>(null);
  const pick =
    (action: () => void, moveFocus = false) =>
    () => {
      if (moveFocus) after.current = action;
      else action();
    };

  const give = onGiveRoles;
  const history = onHistory && status !== "pending" ? onHistory : undefined;
  // Own row, a pending person: no Deactivate or Reactivate (live; the API refuses both).
  const settable = !isMe && status !== "pending";
  const deactivate =
    settable &&
    status === "active" &&
    onDeactivate &&
    (deactivateOffered?.(user) ?? true)
      ? onDeactivate
      : undefined;
  const reactivate =
    settable && status === "deactivated" ? onReactivate : undefined;

  if (!give && !history && !deactivate && !reactivate) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Options for ${label}`}
          aria-haspopup="menu"
          data-people-options={user.id}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          const next = after.current;
          after.current = null;
          if (next) {
            event.preventDefault();
            next();
          }
        }}
      >
        {give ? (
          <DropdownMenuItem onSelect={pick(() => give(user), true)}>
            <Pencil aria-hidden="true" />
            Give roles…
          </DropdownMenuItem>
        ) : null}
        {history ? (
          <DropdownMenuItem onSelect={pick(() => history(user), true)}>
            <History aria-hidden="true" />
            History
          </DropdownMenuItem>
        ) : null}
        {deactivate || reactivate ? (
          give || history ? (
            <DropdownMenuSeparator />
          ) : null
        ) : null}
        {deactivate ? (
          <DropdownMenuItem
            variant="danger"
            onSelect={pick(() => deactivate(user))}
          >
            <X aria-hidden="true" />
            Deactivate…
          </DropdownMenuItem>
        ) : null}
        {reactivate ? (
          <DropdownMenuItem onSelect={pick(() => reactivate(user))}>
            <Check aria-hidden="true" />
            Reactivate
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

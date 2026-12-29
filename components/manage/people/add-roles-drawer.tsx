"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SELECT_CLASS } from "@/components/admin/pager";
import {
  hasTarget,
  NOBODY,
  type PickedUser,
  typedEmail,
  UserPicker,
} from "@/components/admin/user-picker";
import { TEST_GROUP_HINT } from "@/components/admin/users-panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useFieldErrors } from "@/hooks/use-field-errors";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import {
  JURISDICTION_SUPER_ADMINISTRATOR,
  ROLE_DESCRIPTIONS,
} from "@/lib/access/assignable-roles";
import { type JurisdictionRef, roleLabel } from "@/lib/access/types";
import { type AdminUser, assignRoles } from "@/lib/admin-users-api";
import { CHANGE_TAKES_EFFECT, personTitle } from "@/lib/manage/people";

/**
 * Manage > People > Add a person or give roles (M-2, S-6.2; P:4010-4031): a right-hand drawer
 * (kit `Sheet`) that gives one person one or more roles in the jurisdiction being worked in.
 * It is the live `AddRolesForm` (`components/admin/users-panel.tsx`) re-drawn: the same
 * `UserPicker` (the API scopes who a jurisdiction administrator may see), the same
 * `assignRoles` (the refused roles stay ticked, each with the API's reason), the same
 * "Added ... to ... as ..." words. What changes is the drawer, the plain-English line under
 * each role, a test group choice per role, and validation on submit with an error summary
 * (AC-X7) instead of a disabled Add button.
 *
 * One person at a time (BD-9): the prototype's drawer and the live form take one email, and
 * bulk add is not built.
 */

export interface AddRolesRequest {
  /** The listed person the drawer was opened from (Give roles…), or null for a new one. */
  person: AdminUser | null;
  /** A new value for each opening, so the form starts afresh. */
  key: number;
}

export interface AddRolesNotice {
  kind: "done" | "problem";
  text: string;
}

export interface AddRolesDrawerProps {
  /** What the drawer was opened for; `null` keeps it closed. */
  request: AddRolesRequest | null;
  /** What the API says the caller may assign; null while it loads. */
  roles: string[] | null;
  /** Of those, the ones that can be in a jurisdiction's test group. */
  testerRoles: string[];
  rolesError: string | null;
  /** Where roles can be given: the working jurisdiction. */
  jurisdictions: JurisdictionRef[];
  /** The jurisdiction being worked in (the one pre-selected). */
  activeCode: string | null;
  /** Reload the list: called after every submit that reached the API. */
  onAdded: () => Promise<void>;
  /** A status line and toast (D24: the text is also on the page). */
  onNotify: (notice: AddRolesNotice) => void;
  onClose: () => void;
  /** The control to give focus back to when the drawer closes (null: the caller's fallback). */
  returnFocus: (request: AddRolesRequest) => HTMLElement | null;
}

type FieldName = "email" | "jurisdiction" | "roles";

/** The roles of `user` in one jurisdiction (the list only ever shows the caller's own). */
function heldIn(user: AdminUser | null, code: string): string[] {
  if (!user) return [];
  return user.assignments
    .filter((a) => a.jurisdiction?.code === code)
    .map((a) => a.role);
}

export function AddRolesDrawer({
  request,
  onClose,
  returnFocus,
  ...form
}: AddRolesDrawerProps) {
  // The form is the last request's while the drawer slides out.
  const last = useRef<AddRolesRequest | null>(request);
  if (request) last.current = request;
  const shown = request ?? last.current;
  // The form says whether there is something entered and not added.
  const dirty = useRef(false);
  const [confirming, setConfirming] = useState(false);

  /** Close, but ask first when an email or a role is entered and not added. */
  function requestClose() {
    if (dirty.current) setConfirming(true);
    else onClose();
  }

  const fromRow = shown?.person ?? null;
  const title = fromRow
    ? `Give roles · ${personTitle(fromRow)}`
    : "Add a person or give roles";

  return (
    <>
      <Sheet
        open={request !== null}
        onOpenChange={(next) => {
          if (!next) requestClose();
        }}
      >
        <SheetContent
          side="right"
          onCloseAutoFocus={(event) => {
            // Radix gives focus back to its own Trigger, and this drawer has none: it is
            // opened from the header button or from a row's menu.
            event.preventDefault();
            const target = shown ? returnFocus(shown) : null;
            if (target?.isConnected) target.focus();
          }}
        >
          <SheetHeader>
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{CHANGE_TAKES_EFFECT}</SheetDescription>
          </SheetHeader>
          {shown ? (
            <AddRolesForm
              key={shown.key}
              person={fromRow}
              dirtyRef={dirty}
              onRequestClose={requestClose}
              onDone={onClose}
              {...form}
            />
          ) : null}
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Discard what you entered?"
        description="Nobody has been added yet. What you entered will be lost."
        cancelLabel="Keep editing"
        confirmLabel="Discard"
        destructive
        onConfirm={() => onClose()}
      />
    </>
  );
}

function AddRolesForm({
  person,
  roles: offered,
  testerRoles,
  rolesError,
  jurisdictions,
  activeCode,
  onAdded,
  onNotify,
  dirtyRef,
  onRequestClose,
  onDone,
}: Omit<AddRolesDrawerProps, "request" | "onClose" | "returnFocus"> & {
  person: AdminUser | null;
  dirtyRef: { current: boolean };
  onRequestClose: () => void;
  /** Close without asking: the roles were given. */
  onDone: () => void;
}) {
  const [who, setWho] = useState<PickedUser>(
    person ? { user: person, email: person.email } : NOBODY
  );
  const [chosen, setChosen] = useState<string[]>([]);
  const [inTestGroup, setInTestGroup] = useState<string[]>([]);
  const [jurisdiction, setJurisdiction] = useState("");
  const [busy, setBusy] = useState(false);
  // Roles given by an earlier submit of this same drawer (some others were refused).
  const [justAdded, setJustAdded] = useState<string[]>([]);
  const [refused, setRefused] = useState<{ role: string; message: string }[]>(
    []
  );
  const [attempt, setAttempt] = useState(0);
  const errs = useFieldErrors<FieldName>(["email", "jurisdiction", "roles"]);

  // The global role is given on Super administrators, for all jurisdictions (DIAAT-403).
  const roles =
    offered?.filter((role) => role !== JURISDICTION_SUPER_ADMINISTRATOR) ??
    null;

  // Where to add to: the working jurisdiction if it is on offer, else the only one.
  const wanted = jurisdiction || activeCode || "";
  const target =
    jurisdictions.find((j) => j.code === wanted)?.code ??
    (jurisdictions.length === 1 ? jurisdictions[0].code : "");

  const held = [...heldIn(who.user, target), ...justAdded];
  const unsaved = person
    ? chosen.length > 0
    : who.email.trim() !== "" || chosen.length > 0;
  useEffect(() => {
    dirtyRef.current = unsaved;
  }, [dirtyRef, unsaved]);
  // A switch of jurisdiction would reload the tab and lose what is entered.
  useJurisdictionSwitchGuard({ busy, unsaved });

  function toggleRole(role: string, on: boolean) {
    setChosen((current) =>
      on ? [...current, role] : current.filter((r) => r !== role)
    );
    if (!on) setInTestGroup((current) => current.filter((r) => r !== role));
    errs.clear("roles");
  }

  function toggleTestGroup(role: string, on: boolean) {
    setInTestGroup((current) =>
      on ? [...current, role] : current.filter((r) => r !== role)
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setRefused([]);
    const found: Partial<Record<FieldName, string>> = {};
    if (rolesError) {
      // The roles could not be loaded, so there is nothing to give. The button stays
      // enabled (AC-X7): the summary says why and links to the message.
      errs.show({ roles: rolesError });
      return;
    }
    if (!hasTarget(who)) {
      found.email = who.email.trim()
        ? "Enter a sign-in email in the right format, like name@justice.gov.uk"
        : "Enter a sign-in email";
    }
    if (target === "") found.jurisdiction = "Choose a jurisdiction";
    if (chosen.length === 0) found.roles = "Choose at least one role to give";
    errs.show(found);
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    try {
      const email = typedEmail(who);
      const to = who.user ? { user_id: who.user.id } : email ? { email } : null;
      if (!to) return;
      const testable = chosen.filter(
        (role) => testerRoles.includes(role) && inTestGroup.includes(role)
      );
      const result = await assignRoles(to, target, chosen, testable);
      const name = who.user?.email ?? email;
      if (result.added.length > 0) {
        const inGroup = result.added.some((role) => testable.includes(role));
        onNotify({
          kind: "done",
          text: `Added ${name} to ${target} as ${result.added.map(roleLabel).join(", ").toLowerCase()}${inGroup ? ", in the test group" : ""}`,
        });
      }
      for (const failure of result.failed) {
        onNotify({
          kind: "problem",
          text: `${roleLabel(failure.role)} was not added: ${failure.message}`,
        });
      }
      await onAdded();
      if (result.failed.length === 0) {
        dirtyRef.current = false;
        onDone();
        return;
      }
      // Keep what was refused ticked, so it can be seen and corrected.
      setJustAdded((current) => [...current, ...result.added]);
      setChosen(result.failed.map((f) => f.role));
      setInTestGroup((current) =>
        current.filter((r) => result.failed.some((f) => f.role === r))
      );
      setRefused(result.failed);
      setAttempt((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  const failures = refused.map((f) => ({
    id: `add-role-${f.role}`,
    message: `${roleLabel(f.role)} was not added: ${f.message}`,
  }));

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex min-h-0 flex-1 flex-col"
    >
      <SheetBody className="space-y-4">
        <ErrorSummary
          errors={errs.summary}
          focusKey={errs.attempt}
          headingLevel={3}
        />
        <ErrorSummary errors={failures} focusKey={attempt} headingLevel={3} />
        {rolesError ? (
          <p
            id={errs.idFor("roles")}
            tabIndex={-1}
            role="alert"
            className="text-sm text-destructive"
          >
            {rolesError}
          </p>
        ) : (
          <>
            <UserPicker
              id={errs.idFor("email")}
              value={who}
              onChange={(next) => {
                setWho(next);
                errs.clear("email");
              }}
              disabled={busy}
              error={errs.errors.email}
              fixed={person !== null}
            />
            <Field
              id={errs.idFor("jurisdiction")}
              label="Jurisdiction"
              error={errs.errors.jurisdiction}
            >
              {(control) => (
                <select
                  {...control}
                  className={`${SELECT_CLASS} w-full`}
                  value={target}
                  disabled={busy}
                  onChange={(e) => {
                    setJurisdiction(e.target.value);
                    errs.clear("jurisdiction");
                  }}
                >
                  {target === "" && <option value="">Choose one</option>}
                  {jurisdictions.map((j) => (
                    <option key={j.code} value={j.code}>
                      {j.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              group
              id={errs.idFor("roles")}
              label="Roles"
              error={errs.errors.roles}
            >
              {roles === null ? (
                <p className="text-sm text-muted-foreground">
                  Loading the roles you can give...
                </p>
              ) : roles.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  You cannot give any roles here.
                </p>
              ) : (
                <div className="space-y-3">
                  {roles.map((role) => (
                    <RoleChoice
                      key={role}
                      role={role}
                      has={held.includes(role)}
                      ticked={chosen.includes(role)}
                      canTest={testerRoles.includes(role)}
                      inTestGroup={inTestGroup.includes(role)}
                      disabled={busy}
                      onTick={(on) => toggleRole(role, on)}
                      onTestGroup={(on) => toggleTestGroup(role, on)}
                    />
                  ))}
                  {chosen.some((role) => testerRoles.includes(role)) ? (
                    <p className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                      {TEST_GROUP_HINT}
                    </p>
                  ) : null}
                </div>
              )}
              <p className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                Administrators are appointed by a super administrator, in
                Jurisdictions.
              </p>
            </Field>
          </>
        )}
      </SheetBody>
      <SheetFooter>
        <Button type="button" variant="outline" onClick={onRequestClose}>
          Cancel
        </Button>
        {/* Never disabled to block submission (AC-X7): invalid input gets the error summary.
            While the request is in flight it is aria-disabled, as the Button convention says. */}
        <Button type="submit" aria-disabled={busy || undefined}>
          {busy ? (
            <Loader2
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : null}
          {person ? "Save" : "Add"}
        </Button>
      </SheetFooter>
    </form>
  );
}

function RoleChoice({
  role,
  has,
  ticked,
  canTest,
  inTestGroup,
  disabled,
  onTick,
  onTestGroup,
}: {
  role: string;
  /** The person already has the role: shown ticked and disabled. */
  has: boolean;
  ticked: boolean;
  canTest: boolean;
  inTestGroup: boolean;
  disabled: boolean;
  onTick: (on: boolean) => void;
  onTestGroup: (on: boolean) => void;
}) {
  const id = `add-role-${role}`;
  const description = ROLE_DESCRIPTIONS[role];
  return (
    <div>
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          className="mt-0.5"
          checked={has || ticked}
          disabled={has || disabled}
          aria-describedby={description ? `${id}-description` : undefined}
          onCheckedChange={(on) => onTick(on === true)}
        />
        <div className="min-w-0">
          <Label htmlFor={id} className="inline-flex min-h-6 items-center">
            {roleLabel(role)}
            {has ? (
              <span className="font-normal text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]">
                {" "}
                (already has it)
              </span>
            ) : null}
          </Label>
          {description ? (
            <p
              id={`${id}-description`}
              className="text-xs text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
            >
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {canTest && ticked && !has ? (
        <div className="ml-7 mt-1.5 flex items-center gap-2">
          <Checkbox
            id={`${id}-test-group`}
            checked={inTestGroup}
            disabled={disabled}
            onCheckedChange={(on) => onTestGroup(on === true)}
          />
          <Label
            htmlFor={`${id}-test-group`}
            className="inline-flex min-h-6 items-center"
          >
            In the test group
            <span className="sr-only"> as {roleLabel(role).toLowerCase()}</span>
          </Label>
        </div>
      ) : null}
    </div>
  );
}

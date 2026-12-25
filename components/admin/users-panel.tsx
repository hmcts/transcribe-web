"use client";

import { FlaskConical, Loader2, Plus, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pager, SELECT_CLASS } from "@/components/admin/pager";
import { RoleHistory } from "@/components/admin/role-history";
import {
  hasTarget,
  NOBODY,
  type PickedUser,
  typedEmail,
  UserPicker,
} from "@/components/admin/user-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { JURISDICTION_SUPER_ADMINISTRATOR } from "@/lib/access/assignable-roles";
import {
  type JurisdictionRef,
  roleLabel,
} from "@/lib/access/types";
import { errorMessage } from "@/lib/admin-request";
import {
  type AdminAssignment,
  type AdminUser,
  assignRoles,
  deactivateUser,
  deleteAssignment,
  fetchAdminUsers,
  fetchAssignableRoles,
  reactivateUser,
  setTester,
} from "@/lib/admin-users-api";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";

/**
 * Admin > Users (DIAAT-385, DIAAT-391, DIAAT-394, DIAAT-374): the people the
 * caller may manage, with their roles in each jurisdiction, and the history of
 * role changes. Which roles can be given or taken away is whatever
 * `GET /api/admin/roles` says; the API refuses the rest, and the screen shows its
 * reason.
 */

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

export const TAKES_EFFECT =
  "A change takes effect for the person within a few minutes, when their session next refreshes. People added by email get their roles when they first sign in.";

/** What the jurisdiction's test group is for (DIAAT-345, DIAAT-347). */
export const TEST_GROUP_HINT =
  "The test group sees the jurisdiction, and its templates, while they are in test: before they are switched on for everyone.";

function whereLabel(jurisdiction: JurisdictionRef | null): string {
  return jurisdiction ? jurisdiction.code : "All jurisdictions";
}

/** The jurisdiction the caller manages users in: the active context's only, never
 * the others the user holds roles in (DIAAT-403, DIAAT-406). */
function useCallerJurisdictions(): JurisdictionRef[] {
  const { active } = useAccess();
  return active?.jurisdiction ? [active.jurisdiction] : [];
}

export function UsersPanel() {
  const { can } = useAccess();
  const [view, setView] = useState<"people" | "history">("people");
  const [historyOf, setHistoryOf] = useState<AdminUser | null>(null);
  const showHistory = can("role_audit.read");
  const jurisdictions = useCallerJurisdictions();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Users</h2>
          <p className="text-sm text-muted-foreground">{TAKES_EFFECT}</p>
        </div>
        {showHistory && (
          <div role="group" aria-label="Users view" className="flex gap-1">
            <Button
              type="button"
              size="sm"
              variant={view === "people" ? "default" : "outline"}
              aria-pressed={view === "people"}
              onClick={() => setView("people")}
            >
              People
            </Button>
            <Button
              type="button"
              size="sm"
              variant={view === "history" ? "default" : "outline"}
              aria-pressed={view === "history"}
              onClick={() => {
                setHistoryOf(null);
                setView("history");
              }}
            >
              Role history
            </Button>
          </div>
        )}
      </div>
      {view === "history" && showHistory ? (
        <RoleHistory
          key={historyOf?.id ?? "everyone"}
          user={historyOf}
          onShowAll={() => setHistoryOf(null)}
        />
      ) : (
        <PeopleSection
          jurisdictions={jurisdictions}
          onHistory={
            showHistory
              ? (user) => {
                  setHistoryOf(user);
                  setView("history");
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

function PeopleSection({
  jurisdictions,
  onHistory,
}: {
  jurisdictions: JurisdictionRef[];
  /** Show the role history of one person (with `role_audit.read`). */
  onHistory?: (user: AdminUser) => void;
}) {
  const { me } = useAccess();
  const myId = me?.user.id;
  const [roles, setRoles] = useState<string[] | null>(null);
  const [testerRoles, setTesterRoles] = useState<string[]>([]);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [testGroupOnly, setTestGroupOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{
    items: AdminUser[];
    total: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Only the latest request may set the list (a slow earlier one must not win).
  const latest = useRef(0);

  useEffect(() => {
    // Only a changed search goes back to the first page.
    if (searchText === search) return;
    const timer = setTimeout(() => {
      setSearch(searchText);
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText, search]);

  useEffect(() => {
    let current = true;
    fetchAssignableRoles()
      .then((list) => {
        if (!current) return;
        setRoles(list.roles);
        setTesterRoles(list.testerRoles);
      })
      .catch((err) => current && setRolesError(errorMessage(err)));
    return () => {
      current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminUsers({
        search,
        page,
        pageSize: PAGE_SIZE,
        tester: testGroupOnly || undefined,
      });
      if (mine !== latest.current) return;
      // A change (a role removed, someone taken out of the test group) can leave
      // this page empty while earlier pages still have people: go to the last one.
      const last = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
      if (result.items.length === 0 && page > last) {
        setPage(last);
        return;
      }
      setData({ items: result.items, total: result.total });
    } catch (err) {
      if (mine !== latest.current) return;
      setError(errorMessage(err));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [search, page, testGroupOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  // A change reloads with the search, filter and page as they are when it ends,
  // not as they were when it started (they can change while it is under way).
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  const reload = useCallback(() => loadRef.current(), []);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      setConfirming(null);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <AddRolesForm
        // This form gives roles in one jurisdiction; the global role is given on the
        // Super administrators screen, for all jurisdictions (DIAAT-403).
        roles={roles?.filter((role) => role !== JURISDICTION_SUPER_ADMINISTRATOR) ?? null}
        testerRoles={testerRoles}
        rolesError={rolesError}
        jurisdictions={jurisdictions}
        onAdded={reload}
      />

      <section aria-labelledby="users-list-heading" className="space-y-3">
        <h3 id="users-list-heading" className="text-lg font-semibold">
          People
        </h3>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="users-search">Search by email</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground"
                aria-hidden
              />
              <Input
                id="users-search"
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="w-72 pl-8"
                placeholder="Part of an email"
              />
            </div>
          </div>
          {testerRoles.length > 0 && (
            <div className="flex items-center gap-2 pb-2">
              <Checkbox
                id="users-test-group-only"
                checked={testGroupOnly}
                onCheckedChange={(on) => {
                  setTestGroupOnly(on === true);
                  setPage(1);
                }}
              />
              <Label htmlFor="users-test-group-only">Only the test group</Label>
            </div>
          )}
        </div>
        {testerRoles.length > 0 && (
          <p className="text-sm text-muted-foreground">{TEST_GROUP_HINT}</p>
        )}

        {error ? (
          <div role="alert" className="py-4 text-destructive">
            <p>{error}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => void load()}
            >
              Retry
            </Button>
          </div>
        ) : !data ? (
          <div className="flex justify-center py-8" role="status">
            <Loader2
              className="h-6 w-6 animate-spin text-muted-foreground"
              aria-hidden
            />
            <span className="sr-only">Loading users</span>
          </div>
        ) : data.items.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {search
              ? "Nobody matches that search."
              : testGroupOnly
                ? "Nobody is in the test group yet."
                : "No users yet."}
          </p>
        ) : (
          <>
            <Table aria-busy={loading}>
              <TableCaption className="sr-only">
                Users, with their roles and status
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Roles</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-44" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((user) => (
                  <UserRow
                    key={`${user.id}:${user.email}`}
                    user={user}
                    isMe={user.id === myId}
                    assignable={roles ?? []}
                    testerRoles={testerRoles}
                    scope={jurisdictions.map((j) => j.code)}
                    confirming={confirming}
                    onConfirming={setConfirming}
                    busy={busy}
                    onRemove={(assignment) =>
                      run(
                        () => deleteAssignment(assignment.id),
                        `Removed ${roleLabel(assignment.role)} from ${user.email}`
                      )
                    }
                    onTester={(assignment, tester) =>
                      run(
                        async () => {
                          await setTester(assignment.id, tester);
                        },
                        `${tester ? "Put" : "Took"} ${user.email} ${tester ? "in" : "out of"} the ${whereLabel(assignment.jurisdiction)} test group as ${roleLabel(assignment.role).toLowerCase()}`
                      )
                    }
                    onHistory={onHistory && (() => onHistory(user))}
                    onSetActive={(active) =>
                      run(
                        () =>
                          active
                            ? reactivateUser(user.id)
                            : deactivateUser(user.id),
                        `${active ? "Reactivated" : "Deactivated"} ${user.email}`
                      )
                    }
                  />
                ))}
              </TableBody>
            </Table>
            <Pager
              page={page}
              pageSize={PAGE_SIZE}
              total={data.total}
              onPage={setPage}
              disabled={loading}
            />
          </>
        )}
      </section>
    </div>
  );
}

function UserRow({
  user,
  isMe,
  assignable,
  testerRoles,
  scope,
  confirming,
  onConfirming,
  busy,
  onRemove,
  onTester,
  onSetActive,
  onHistory,
}: {
  user: AdminUser;
  isMe: boolean;
  /** The roles the API says the caller may assign (and so remove). */
  assignable: string[];
  /** Of those, the ones that can be in a jurisdiction's test group. */
  testerRoles: string[];
  /** The jurisdictions the caller manages: a role elsewhere is not theirs to remove. */
  scope: string[];
  confirming: string | null;
  onConfirming: (key: string | null) => void;
  busy: boolean;
  onRemove: (assignment: AdminAssignment) => void;
  onTester: (assignment: AdminAssignment, tester: boolean) => void;
  onSetActive: (active: boolean) => void;
  onHistory?: () => void;
}) {
  const deactivateKey = `deactivate:${user.id}`;
  const canDeactivate = user.assignments.every((a) =>
    assignable.includes(a.role)
  );
  const confirmingAssignment = user.assignments.find(
    (a) => `assignment:${a.id}` === confirming
  );
  return (
    <TableRow>
      <TableCell className="align-top">
        <div className="font-medium">
          {user.email}
          {isMe && <span className="ml-1 font-normal text-muted-foreground">(you)</span>}
        </div>
        {user.name && (
          <div className="text-xs text-muted-foreground">{user.name}</div>
        )}
      </TableCell>
      <TableCell className="align-top">
        {user.assignments.length === 0 ? (
          <span className="text-sm text-muted-foreground">No roles</span>
        ) : (
          <ul className="flex flex-wrap gap-1.5" aria-label={`Roles of ${user.email}`}>
            {user.assignments.map((assignment) => {
              const text = `${roleLabel(assignment.role)} in ${whereLabel(assignment.jurisdiction)}`;
              const removable =
                assignable.includes(assignment.role) &&
                scope.includes(assignment.jurisdiction?.code ?? "");
              const testable = removable && testerRoles.includes(assignment.role);
              const tester = assignment.tester === true;
              return (
                <li
                  key={assignment.id}
                  className="inline-flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2.5 pr-1 text-xs"
                >
                  <span>{text}</span>
                  {tester && (
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      Test group
                    </Badge>
                  )}
                  {testable && (
                    <button
                      type="button"
                      className={`rounded-full p-0.5 hover:bg-primary/10 focus-visible:outline focus-visible:outline-2 ${tester ? "text-primary" : "text-muted-foreground"}`}
                      aria-label={
                        tester
                          ? `Take ${text} of ${user.email} out of the test group`
                          : `Put ${text} of ${user.email} in the test group`
                      }
                      title={tester ? "Take out of the test group" : "Put in the test group"}
                      aria-pressed={tester}
                      disabled={busy}
                      onClick={() => onTester(assignment, !tester)}
                    >
                      <FlaskConical className="h-3 w-3" aria-hidden />
                    </button>
                  )}
                  {removable && (
                    <button
                      type="button"
                      className="rounded-full p-0.5 hover:bg-destructive/10 hover:text-destructive focus-visible:outline focus-visible:outline-2"
                      aria-label={`Remove ${text} from ${user.email}`}
                      disabled={busy}
                      onClick={() => onConfirming(`assignment:${assignment.id}`)}
                    >
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {confirmingAssignment && (
          <div
            role="alertdialog"
            aria-label="Confirm removing a role"
            className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 p-2 text-sm"
          >
            <span>
              Remove {roleLabel(confirmingAssignment.role)} in{" "}
              {whereLabel(confirmingAssignment.jurisdiction)} from {user.email}?
            </span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => onRemove(confirmingAssignment)}
            >
              Remove role
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onConfirming(null)}
            >
              Keep
            </Button>
          </div>
        )}
      </TableCell>
      <TableCell className="align-top">
        {user.pending ? (
          <Badge variant="outline">Not signed in yet</Badge>
        ) : user.is_active ? (
          <Badge variant="secondary">Active</Badge>
        ) : (
          <Badge variant="destructive">Deactivated</Badge>
        )}
      </TableCell>
      <TableCell className="text-right align-top">
        {user.pending || isMe ? null : confirming === deactivateKey ? (
          <span className="inline-flex gap-1">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => onSetActive(false)}
            >
              Confirm deactivate
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onConfirming(null)}
            >
              Keep
            </Button>
          </span>
        ) : user.is_active ? (
          // The API refuses (403 `assignment_not_allowed`) to deactivate anyone
          // who holds a role the caller may not assign, so the button is only
          // offered where every role shown is one of `GET /api/admin/roles`.
          canDeactivate && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`Deactivate ${user.email}`}
              onClick={() => onConfirming(deactivateKey)}
            >
              Deactivate
            </Button>
          )
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            aria-label={`Reactivate ${user.email}`}
            onClick={() => onSetActive(true)}
          >
            Reactivate
          </Button>
        )}
        {onHistory && !user.pending && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-1"
            aria-label={`Role history of ${user.email}`}
            onClick={onHistory}
          >
            History
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

// ---------------------------------------------------------------------------
// Add a user, or add roles to one
// ---------------------------------------------------------------------------

export function AddRolesForm({
  roles,
  testerRoles,
  rolesError,
  jurisdictions,
  onAdded,
  initialWho,
}: {
  /** What the API says the caller may assign; null while it loads. */
  roles: string[] | null;
  /** Of those, the ones that can be in a jurisdiction's test group. */
  testerRoles: string[];
  rolesError: string | null;
  jurisdictions: JurisdictionRef[];
  onAdded: () => Promise<void>;
  /** Start with this person chosen (the People page's "Give roles" on a row). */
  initialWho?: PickedUser;
}) {
  const { active } = useAccess();
  const [who, setWho] = useState<PickedUser>(initialWho ?? NOBODY);
  const [chosen, setChosen] = useState<string[]>([]);
  const [inTestGroup, setInTestGroup] = useState(false);
  const [jurisdiction, setJurisdiction] = useState("");
  const [busy, setBusy] = useState(false);
  // An email typed but not added is a change a context switch would lose.
  useJurisdictionSwitchGuard({
    busy,
    unsaved: who.email.trim() !== "" || chosen.length > 0,
  });

  // Where to add to: the working jurisdiction if there is one, else the only
  // one on offer; a global role (no working jurisdiction) must choose.
  const wanted = jurisdiction || active?.jurisdiction?.code || "";
  const target =
    jurisdictions.find((j) => j.code === wanted)?.code ??
    (jurisdictions.length === 1 ? jurisdictions[0].code : "");

  const ready = hasTarget(who) && chosen.length > 0 && target !== "" && !busy;
  const testable = chosen.filter((role) => testerRoles.includes(role));

  function toggle(role: string, on: boolean) {
    setChosen((current) =>
      on ? [...current, role] : current.filter((r) => r !== role)
    );
  }

  async function submit() {
    setBusy(true);
    try {
      const email = typedEmail(who);
      const to = who.user ? { user_id: who.user.id } : email ? { email } : null;
      if (!to) return;
      const result = await assignRoles(to, target, chosen, inTestGroup ? testable : []);
      const name = who.user?.email ?? email;
      if (result.added.length > 0) {
        const inGroup = inTestGroup && result.added.some((role) => testable.includes(role));
        toast.success(
          `Added ${name} to ${target} as ${result.added.map(roleLabel).join(", ").toLowerCase()}${inGroup ? ", in the test group" : ""}`
        );
      }
      for (const failure of result.failed) {
        toast.error(`${roleLabel(failure.role)} was not added: ${failure.message}`);
      }
      if (result.failed.length === 0) {
        setWho(NOBODY);
        setChosen([]);
        setInTestGroup(false);
      } else {
        // Keep what was refused ticked, so it can be seen and corrected.
        setChosen(result.failed.map((f) => f.role));
      }
      await onAdded();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="add-user-heading"
      className="space-y-4 rounded-md border p-4"
    >
      <h3 id="add-user-heading" className="text-lg font-semibold">
        Add a user or give roles
      </h3>
      {rolesError ? (
        <p role="alert" className="text-sm text-destructive">
          {rolesError}
        </p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void submit();
          }}
        >
          <div className="flex flex-col items-start gap-4">
            <UserPicker id="add-user" value={who} onChange={setWho} disabled={busy} />
            <div className="flex flex-col gap-1">
              <Label htmlFor="add-jurisdiction">Jurisdiction</Label>
              <select
                id="add-jurisdiction"
                className={SELECT_CLASS}
                value={target}
                disabled={busy}
                onChange={(e) => setJurisdiction(e.target.value)}
              >
                {target === "" && <option value="">Choose one</option>}
                {jurisdictions.map((j) => (
                  <option key={j.code} value={j.code}>
                    {j.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Roles</legend>
            {roles === null ? (
              <p className="text-sm text-muted-foreground">Loading the roles you can give...</p>
            ) : roles.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                You cannot give any roles here.
              </p>
            ) : (
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {roles.map((role) => (
                  <div key={role} className="flex items-center gap-2">
                    <Checkbox
                      id={`add-role-${role}`}
                      checked={chosen.includes(role)}
                      disabled={busy}
                      onCheckedChange={(on) => toggle(role, on === true)}
                    />
                    <Label htmlFor={`add-role-${role}`}>{roleLabel(role)}</Label>
                  </div>
                ))}
              </div>
            )}
          </fieldset>
          {testable.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="add-test-group"
                  checked={inTestGroup}
                  disabled={busy}
                  onCheckedChange={(on) => setInTestGroup(on === true)}
                  aria-describedby="add-test-group-hint"
                />
                <Label htmlFor="add-test-group">In the test group</Label>
              </div>
              <p id="add-test-group-hint" className="text-xs text-muted-foreground">
                {TEST_GROUP_HINT}
              </p>
            </div>
          )}
          <Button type="submit" disabled={!ready}>
            {busy ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-1 h-4 w-4" />
            )}
            Add
          </Button>
        </form>
      )}
    </section>
  );
}

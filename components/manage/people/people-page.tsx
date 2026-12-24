"use client";

import { Loader2, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pager } from "@/components/admin/pager";
import { TEST_GROUP_HINT } from "@/components/admin/users-panel";
import {
  AddRolesDrawer,
  type AddRolesRequest,
} from "@/components/manage/people/add-roles-drawer";
import { DeactivateDialog } from "@/components/manage/people/deactivate-dialog";
import { PeopleTable } from "@/components/manage/people/people-table";
import { RemoveRoleDialog } from "@/components/manage/people/remove-role-dialog";
import { RoleHistoryDrawer } from "@/components/manage/role-history-drawer";
import { RoleHistoryTable } from "@/components/manage/role-history-table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { useManageJurisdiction } from "@/hooks/use-manage-jurisdiction";
import { roleLabel } from "@/lib/access/types";
import { errorMessage } from "@/lib/admin-request";
import {
  type AdminAssignment,
  type AdminUser,
  deactivateUser,
  deleteAssignment,
  fetchAdminUsers,
  fetchAssignableRoles,
  reactivateUser,
  setTester,
} from "@/lib/admin-users-api";
import {
  canDeactivateHere,
  deactivatedText,
  reactivatedText,
} from "@/lib/manage/deactivation";
import {
  ADDED_BY_EMAIL_HINT,
  emptyText,
  peopleSubtitle,
  personLabels,
  resultsStatus,
  whereLabel,
} from "@/lib/manage/people";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";

/**
 * Manage > People (M-2, S-6.2; P:3969-3984): the people the caller may manage in the
 * jurisdiction they work in, with their roles as chips, their status, the test group and an
 * options menu. It keeps the data flow of the live `UsersPanel`: `fetchAdminUsers` and
 * `fetchAssignableRoles`, 25 to a page, a search that waits 300 ms, and only the latest
 * request may set the list.
 *
 * Remove role, Deactivate and Reactivate are manageother-32 (D35): Remove role and Deactivate
 * ask a named confirm (`RemoveRoleDialog`, `DeactivateDialog`), Reactivate does not (BD-9).
 * Deactivate is offered where `canDeactivateHere` says it can succeed, and the API's refusal
 * is shown in the dialog, which stays open. The Role history view is the table of
 * manageother-10, and History on a row opens its drawer (`role_audit.read`).
 */

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

type Notice = { kind: "done" | "problem"; text: string };

export function PeoplePage() {
  const { can, active, me } = useAccess();
  const jurisdiction = useManageJurisdiction();
  const myId = me?.user.id;
  const canSeeHistory = can("role_audit.read");
  // The jurisdiction the caller manages users in: the active context's only (DIAAT-403, 406).
  const scope = active?.jurisdiction ? [active.jurisdiction] : [];
  const activeCode = active?.jurisdiction?.code ?? jurisdiction?.code ?? null;

  const [view, setView] = useState<"people" | "history">("people");
  const [historyOf, setHistoryOf] = useState<AdminUser | null>(null);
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
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [adding, setAdding] = useState<AddRolesRequest | null>(null);
  const [removing, setRemoving] = useState<{
    user: AdminUser;
    assignment: AdminAssignment;
  } | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState<AdminUser | null>(null);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);
  // What a search or the test-group filter did to the list, said once to a screen reader.
  const [resultNote, setResultNote] = useState("");
  const announceNext = useRef(false);
  // The options button the History drawer was opened from: focus goes back to it.
  const historyOpener = useRef<HTMLElement | null>(null);
  // Only the latest request may set the list (a slow earlier one must not win).
  const latest = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Only a changed search goes back to the first page.
    if (searchText === search) return;
    const timer = setTimeout(() => {
      announceNext.current = true;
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
    // Cleared first, so the same answer twice is still heard.
    if (announceNext.current) setResultNote("");
    try {
      const result = await fetchAdminUsers({
        search,
        page,
        pageSize: PAGE_SIZE,
        tester: testGroupOnly || undefined,
      });
      if (mine !== latest.current) return;
      // A change (a role removed, someone taken out of the test group) can leave this page
      // empty while earlier pages still have people: go to the last one.
      const last = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
      if (result.items.length === 0 && page > last) {
        setPage(last);
        return;
      }
      setData({ items: result.items, total: result.total });
      if (announceNext.current) {
        announceNext.current = false;
        setResultNote(resultsStatus(result.total));
      }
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

  // A change reloads with the search, filter and page as they are when it ends, not as
  // they were when it started (they can change while it is under way).
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  const reload = useCallback(() => loadRef.current(), []);

  const say = useCallback((next: Notice) => {
    setNotice(next);
    if (next.kind === "done") toast.success(next.text);
    else toast.error(next.text);
  }, []);

  const rules = {
    assignable: roles ?? [],
    testerRoles,
    scope: scope.map((j) => j.code),
  };

  async function changeTester(
    user: AdminUser,
    assignment: AdminAssignment,
    on: boolean
  ) {
    setBusy(true);
    try {
      await setTester(assignment.id, on);
      say({
        kind: "done",
        text: `${on ? "Put" : "Took"} ${user.email} ${on ? "in" : "out of"} the ${whereLabel(assignment.jurisdiction)} test group as ${roleLabel(assignment.role).toLowerCase()}`,
      });
      await reload();
    } catch (err) {
      say({ kind: "problem", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const optionsButtonOf = (userId: string) =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-people-options]")
    ).find((el) => el.dataset.peopleOptions === userId) ?? null;

  /** After a change the control that was used may be gone: focus the row's options button, else the heading. */
  function focusRowOrHeading(userId: string) {
    setTimeout(() => {
      (optionsButtonOf(userId) ?? headingRef.current)?.focus();
    }, 50);
  }

  async function removeRole() {
    if (!removing) return;
    const { user, assignment } = removing;
    setRemoveError(null);
    try {
      await deleteAssignment(assignment.id);
    } catch (err) {
      // The dialog stays open with the API's reason.
      setRemoveError(errorMessage(err));
      throw err;
    }
    say({
      kind: "done",
      text: `Removed ${roleLabel(assignment.role)} from ${user.email}`,
    });
    await reload();
    focusRowOrHeading(user.id);
  }

  async function deactivate() {
    if (!deactivating) return;
    const user = deactivating;
    setDeactivateError(null);
    try {
      await deactivateUser(user.id);
    } catch (err) {
      // The dialog stays open with the API's reason, and the status line keeps it once the
      // dialog is closed (the person has roles in other jurisdictions too, or it is themselves).
      const message = errorMessage(err);
      setDeactivateError(message);
      setNotice({ kind: "problem", text: message });
      throw err;
    }
    say({ kind: "done", text: deactivatedText(labelOf(user)) });
    await reload();
  }

  async function reactivate(user: AdminUser) {
    setBusy(true);
    try {
      await reactivateUser(user.id);
      say({ kind: "done", text: reactivatedText(labelOf(user)) });
      await reload();
    } catch (err) {
      // The API's reason stays on the status line; nothing is lost from the page.
      say({ kind: "problem", text: errorMessage(err) });
    } finally {
      setBusy(false);
      focusRowOrHeading(user.id);
    }
  }

  /** A person's name in a dialog or a line of status: with the email when another row shares the name. */
  const labelOf = personLabels(data?.items ?? []);

  const giveRolesTo = (user: AdminUser | null) =>
    setAdding({ person: user, key: Date.now() });

  /** Where focus goes when the drawer closes: the row's options button, the add button, the heading. */
  function addDrawerReturnFocus(request: AddRolesRequest): HTMLElement | null {
    const options = request.person
      ? optionsButtonOf(request.person.id)
      : addButtonRef.current;
    return options ?? headingRef.current;
  }

  const showingHistory = view === "history" && canSeeHistory;
  const jurisdictionName = jurisdiction?.name ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-[min(100%,24rem)] flex-1">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight focus:outline-none"
          >
            People
          </h1>
          <p className="mt-1.5 max-w-[660px] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
            {peopleSubtitle(jurisdictionName)}
          </p>
        </div>
        <div className="flex w-full max-w-[22rem] flex-col items-start gap-1.5 sm:w-auto sm:shrink-0 sm:items-end">
          <Button
            ref={addButtonRef}
            type="button"
            aria-haspopup="dialog"
            aria-describedby="people-add-hint"
            onClick={() => giveRolesTo(null)}
          >
            <Plus aria-hidden="true" />
            Add a person or give roles
          </Button>
          <p
            id="people-add-hint"
            className="text-xs text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))] sm:text-right"
          >
            {ADDED_BY_EMAIL_HINT}
          </p>
        </div>
      </div>

      <p
        role="status"
        data-slot="people-notice"
        className={
          notice?.kind === "problem"
            ? "text-sm text-[color:var(--bn-danger,hsl(var(--destructive)))]"
            : "text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
        }
      >
        {notice?.text}
      </p>

      <AddRolesDrawer
        request={adding}
        // This drawer gives roles in one jurisdiction; the global role is given on the
        // Super administrators screen, for all jurisdictions (DIAAT-403).
        roles={roles}
        testerRoles={testerRoles}
        rolesError={rolesError}
        jurisdictions={scope}
        activeCode={activeCode}
        onAdded={reload}
        onNotify={say}
        onClose={() => setAdding(null)}
        returnFocus={addDrawerReturnFocus}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {canSeeHistory ? (
          <Segmented
            aria-label="Show"
            value={view}
            onValueChange={setView}
            options={[
              { value: "people", label: "People" },
              { value: "history", label: "Role history" },
            ]}
          />
        ) : (
          <span />
        )}
        {showingHistory ? null : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {testerRoles.length > 0 ? (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="people-test-group-only"
                  checked={testGroupOnly}
                  aria-describedby="people-test-group-hint"
                  onCheckedChange={(on) => {
                    announceNext.current = true;
                    setTestGroupOnly(on === true);
                    setPage(1);
                  }}
                />
                <Label htmlFor="people-test-group-only">
                  Only the test group
                </Label>
              </div>
            ) : null}
            <div className="relative">
              <Label htmlFor="people-search" className="sr-only">
                Search by email
              </Label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]"
              />
              <Input
                id="people-search"
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                className="w-72 max-w-full pl-8"
                placeholder="Part of an email"
              />
            </div>
          </div>
        )}
      </div>
      {!showingHistory && testerRoles.length > 0 ? (
        <p
          id="people-test-group-hint"
          className="-mt-2 max-w-[720px] text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
        >
          {TEST_GROUP_HINT}
        </p>
      ) : null}

      {/* Always on the page, so a screen reader hears it change: what a search or the test-group
          filter found. */}
      <p role="status" data-slot="people-results" className="sr-only">
        {resultNote}
      </p>

      {showingHistory ? (
        <RoleHistoryTable
          caption={
            jurisdictionName
              ? `Role history in ${jurisdictionName}`
              : "Role history"
          }
        />
      ) : error ? (
        <div
          role="alert"
          className="py-4 text-[color:var(--bn-danger,hsl(var(--destructive)))]"
        >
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
            aria-hidden="true"
            className="size-6 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
          <span className="sr-only">Loading people</span>
        </div>
      ) : data.items.length === 0 ? (
        <p className="py-4 text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          {emptyText({ search, testGroupOnly })}
        </p>
      ) : (
        <>
          <PeopleTable
            users={data.items}
            myId={myId}
            rules={rules}
            activeCode={activeCode}
            jurisdictionName={jurisdictionName}
            busy={busy}
            loading={loading}
            onTester={changeTester}
            onRemove={(user, assignment) => {
              setRemoveError(null);
              setRemoving({ user, assignment });
            }}
            onGiveRoles={giveRolesTo}
            onHistory={
              canSeeHistory
                ? (user) => {
                    historyOpener.current = optionsButtonOf(user.id);
                    setHistoryOf(user);
                  }
                : undefined
            }
            // Offered where it can succeed; the API's refusal is shown in the dialog.
            deactivateOffered={(user) =>
              roles !== null &&
              canDeactivateHere(user, { assignable: roles, myId })
            }
            onDeactivate={(user) => {
              setDeactivateError(null);
              setDeactivating(user);
            }}
            onReactivate={(user) => void reactivate(user)}
          />
          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={data.total}
            onPage={setPage}
            disabled={loading}
          />
        </>
      )}

      {removing ? (
        <RemoveRoleDialog
          user={removing.user}
          personName={labelOf(removing.user)}
          assignment={removing.assignment}
          isMe={removing.user.id === myId}
          jurisdictionName={jurisdictionName}
          error={removeError}
          onConfirm={removeRole}
          onClose={() => setRemoving(null)}
        />
      ) : null}

      {deactivating ? (
        <DeactivateDialog
          name={labelOf(deactivating)}
          error={deactivateError}
          onConfirm={deactivate}
          onClose={() => {
            // The menu item that opened it is gone: back to the row's options button.
            focusRowOrHeading(deactivating.id);
            setDeactivating(null);
          }}
        />
      ) : null}

      <RoleHistoryDrawer
        person={
          historyOf
            ? {
                id: historyOf.id,
                name: historyOf.name,
                email: historyOf.email,
                isActive: historyOf.is_active,
              }
            : null
        }
        scope="people"
        jurisdictionName={jurisdictionName}
        onClose={() => setHistoryOf(null)}
        returnFocusRef={historyOpener}
      />
    </div>
  );
}

"use client";

import { Loader2, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pager } from "@/components/admin/pager";
import { RoleHistoryDrawer } from "@/components/manage/role-history-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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
  TableRowHeader,
} from "@/components/ui/table";
import { errorMessage } from "@/lib/admin-request";
import {
  type AdminUser,
  deactivateUser,
  fetchAdminUsers,
  reactivateUser,
} from "@/lib/admin-users-api";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import {
  ACCOUNTS_SUBTITLE,
  canToggleAccount,
  deactivateConfirm,
  jurisdictionsLabel,
  toggledText,
} from "@/lib/manage/accounts";
import {
  emptyText,
  initialsOf,
  personTitle,
  STATUS_TEXT,
  STATUS_VARIANT,
  statusOf,
} from "@/lib/manage/people";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";

/**
 * Manage > All accounts (M-12, S-6.13; P:4243-4251; `accounts.manage`). Every account, whatever
 * jurisdictions its roles are in: deactivate it (after a confirm that names the person) or
 * reactivate it (no confirm: it gives nothing up), and read the history of its role changes in
 * a drawer (`role_audit.read`). The re-skin of the live `UserAccountsPanel` (`/admin`, unchanged
 * while `redesign_manage` is off): the same calls, 25 to a page, a search by email that waits
 * 300 ms (BD-8), only the latest request may set the list, and a change holds a jurisdiction
 * switch (`holdJurisdictionSwitch`).
 *
 * No Deactivate on the caller's own row (the API answers 403 `cannot_deactivate_self`) or on an
 * account that has not signed in yet. An account of the system administrator is never listed
 * (DIAAT-389) and the API refuses to deactivate it (DIAAT-407); this page does not name that role
 * and has nothing to hide, and the API's message, if one slips through, is shown as it is.
 */

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;

type Notice = { kind: "done" | "problem"; text: string };

export function AccountsPage() {
  const { me, can } = useAccess();
  const myId = me?.user.id;
  const showHistory = can("role_audit.read");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{
    items: AdminUser[];
    total: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [historyOf, setHistoryOf] = useState<AdminUser | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  // The "Role history" button that opened the drawer: focus goes back to it.
  const historyOpener = useRef<HTMLElement | null>(null);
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

  const load = useCallback(async () => {
    const mine = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminUsers({
        search,
        page,
        pageSize: PAGE_SIZE,
      });
      if (mine !== latest.current) return;
      setData({ items: result.items, total: result.total });
    } catch (err) {
      if (mine !== latest.current) return;
      setError(errorMessage(err));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [search, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // A change finishing after the search or page moved on refreshes what is shown now.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const say = useCallback((next: Notice) => {
    setNotice(next);
    if (next.kind === "done") toast.success(next.text);
    else toast.error(next.text);
  }, []);

  // The pending focus move, cleared if the page goes away first.
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (focusTimer.current) clearTimeout(focusTimer.current);
    },
    []
  );

  /**
   * The button that was pressed is replaced by its opposite: focus that, on the same row. If the
   * row is gone (the reload failed, or the list changed), focus the Retry button, else the status
   * line, so focus is never lost to the page body.
   */
  function focusRowAction(userId: string) {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => {
      focusTimer.current = null;
      const target =
        Array.from(
          document.querySelectorAll<HTMLElement>("[data-account-action]")
        ).find((el) => el.dataset.accountAction === userId) ??
        document.querySelector<HTMLElement>("[data-slot='accounts-retry']") ??
        document.querySelector<HTMLElement>("[data-slot='accounts-notice']");
      target?.focus();
    }, 50);
  }

  async function setActive(user: AdminUser, active: boolean) {
    const name = personTitle(user);
    setBusy(true);
    setToggleError(null);
    try {
      await holdJurisdictionSwitch(
        active ? reactivateUser(user.id) : deactivateUser(user.id)
      );
    } catch (err) {
      // The API's own reason, as it is (a refusal for yourself, or for an account it protects).
      const message = errorMessage(err);
      setToggleError(message);
      say({ kind: "problem", text: message });
      setBusy(false);
      throw err;
    }
    say({ kind: "done", text: toggledText(name, active) });
    try {
      await loadRef.current();
    } finally {
      setBusy(false);
    }
    focusRowAction(user.id);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight focus:outline-none"
        >
          All accounts
        </h1>
        <p className="mt-1.5 max-w-[660px] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          {ACCOUNTS_SUBTITLE}
        </p>
      </div>

      <p
        role="status"
        data-slot="accounts-notice"
        tabIndex={-1}
        className={
          notice?.kind === "problem"
            ? "text-sm text-[color:var(--bn-danger,hsl(var(--destructive)))]"
            : "text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
        }
      >
        {notice?.text}
      </p>

      <div className="relative w-72 max-w-full">
        <Label htmlFor="accounts-search" className="sr-only">
          Search by email
        </Label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]"
        />
        <Input
          id="accounts-search"
          type="search"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          className="w-full pl-8"
          placeholder="Part of an email"
        />
      </div>

      {error ? (
        <div
          role="alert"
          className="py-4 text-[color:var(--bn-danger,hsl(var(--destructive)))]"
        >
          <p>{error}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            data-slot="accounts-retry"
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
          <span className="sr-only">Loading accounts</span>
        </div>
      ) : data.items.length === 0 ? (
        <p className="py-4 text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          {emptyText({ search, testGroupOnly: false })}
        </p>
      ) : (
        <>
          <div
            data-slot="accounts-table"
            className="overflow-hidden rounded-[var(--bn-r-lg,0.5rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))]"
          >
            <Table aria-busy={loading}>
              <TableCaption className="sr-only">All accounts</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead>Jurisdictions</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((user) => {
                  const title = personTitle(user);
                  const status = statusOf(user);
                  const offered = canToggleAccount(user, myId);
                  const confirm = deactivateConfirm(title);
                  return (
                    <TableRow
                      key={`${user.id}:${user.email}`}
                      data-account={user.id}
                    >
                      <TableRowHeader className="align-top font-normal">
                        <div className="flex items-center gap-3">
                          <span
                            aria-hidden="true"
                            data-slot="accounts-avatar"
                            className="grid size-[30px] shrink-0 place-items-center rounded-full border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface-2,hsl(var(--muted)))] text-[11px] font-bold text-[color:var(--bn-text-2,hsl(var(--foreground)))]"
                          >
                            {initialsOf(user)}
                          </span>
                          <div className="min-w-0">
                            <div className="font-semibold">
                              {title}
                              {user.id === myId ? (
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
                      <TableCell className="align-top text-sm">
                        {jurisdictionsLabel(user)}
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge as="span" dot variant={STATUS_VARIANT[status]}>
                          {STATUS_TEXT[status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-wrap justify-end gap-2">
                          {offered && status === "active" ? (
                            <ConfirmDialog
                              title={confirm.title}
                              description={confirm.description}
                              confirmLabel="Deactivate"
                              destructive
                              onOpenChange={(open) => {
                                if (!open) setToggleError(null);
                              }}
                              onConfirm={() => setActive(user, false)}
                              trigger={
                                <Button
                                  type="button"
                                  variant="danger"
                                  size="sm"
                                  disabled={busy}
                                  data-account-action={user.id}
                                >
                                  Deactivate{" "}
                                  <span className="sr-only">{title}</span>
                                </Button>
                              }
                            >
                              {toggleError ? (
                                <p
                                  role="alert"
                                  className="text-sm text-[color:var(--bn-danger,hsl(var(--destructive)))]"
                                >
                                  {toggleError}
                                </p>
                              ) : null}
                            </ConfirmDialog>
                          ) : null}
                          {offered && status === "deactivated" ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              data-account-action={user.id}
                              onClick={() =>
                                void setActive(user, true).catch(() => {
                                  // Already said: the status line and the toast.
                                })
                              }
                            >
                              Reactivate{" "}
                              <span className="sr-only">{title}</span>
                            </Button>
                          ) : null}
                          {showHistory && !user.pending ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={(event) => {
                                historyOpener.current = event.currentTarget;
                                setHistoryOf(user);
                              }}
                            >
                              Role history{" "}
                              <span className="sr-only">for {title}</span>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={data.total}
            onPage={setPage}
            disabled={loading}
          />
        </>
      )}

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
        scope="accounts"
        onClose={() => setHistoryOf(null)}
        returnFocusRef={historyOpener}
      />
    </div>
  );
}

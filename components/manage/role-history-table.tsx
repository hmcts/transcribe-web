"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Pager } from "@/components/admin/pager";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { roleLabel } from "@/lib/access/types";
import { errorMessage } from "@/lib/admin-request";
import {
  actorLabel,
  describeRoleChange,
  fetchRoleHistory,
  type RoleHistoryEntry,
  type RoleHistoryPage,
} from "@/lib/admin-users-api";
import { useAccess } from "@/providers/access";

export const ROLE_HISTORY_PAGE_SIZE = 50;

/**
 * The badge colour of a change (P:3971-3975: green given, amber removed, blue test group,
 * red deactivated). The badge always carries the words of `describeRoleChange`, so colour is
 * extra and never the only signal (AC-X11). A change this release does not know is neutral.
 */
export function roleChangeTone(
  change: string
): NonNullable<BadgeProps["variant"]> {
  switch (change) {
    case "assignment.added":
    case "access_request.approved":
    case "user.reactivated":
      return "green";
    case "assignment.removed":
    case "membership.leave":
      return "amber";
    case "test_group.added":
    case "test_group.removed":
      return "blue";
    case "user.deactivated":
    case "access_request.rejected":
      return "red";
    default:
      return "neutral";
  }
}

function formatTime(timestamp: string): string {
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime())
    ? timestamp
    : parsed.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** "as jurisdiction administrator in IAC": the context the actor acted in (live wording). */
function actorContextLine(entry: RoleHistoryEntry): string | null {
  const context = entry.actor_context;
  if (!context?.role) return null;
  const where = context.jurisdiction ? ` in ${context.jurisdiction}` : "";
  return `as ${roleLabel(context.role).toLowerCase()}${where}`;
}

export interface RoleHistoryTableProps {
  /** Only the changes made to this person (`?user=`); omit for everyone's. */
  user?: { id: string } | null;
  /** The table's name, for a screen reader (the caption is visually hidden). */
  caption?: string;
  /** Leave the Person column out, as in a per-person drawer where it is always the same. */
  hidePerson?: boolean;
}

/**
 * The role-change history the API shows the caller (`GET /api/admin/role-history`,
 * `role_audit.read`): a jurisdiction administrator's own jurisdiction, a super
 * administrator's every jurisdiction (DIAAT-406). The scope is the API's; the UI adds no
 * filter. Newest first, 50 to a page. Used by People, All accounts and the per-person
 * drawer (`role-history-drawer.tsx`). Key it by the person so it starts again for another.
 *
 * Renders nothing, and asks for nothing, without `role_audit.read`.
 */
export function RoleHistoryTable({
  user,
  caption = "Role history",
  hidePerson = false,
}: RoleHistoryTableProps) {
  const { can } = useAccess();
  const allowed = can("role_audit.read");
  const userId = user?.id;
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<RoleHistoryPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!allowed) return;
    let current = true;
    // `attempt` is read so that "Try again" runs this again for the same page.
    void attempt;
    setLoading(true);
    setError(null);
    fetchRoleHistory({ user: userId, page, pageSize: ROLE_HISTORY_PAGE_SIZE })
      .then((result) => current && setData(result))
      .catch((err) => current && setError(errorMessage(err)))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [allowed, userId, page, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  if (!allowed) return null;

  if (error) {
    return (
      <div className="space-y-3 py-4">
        <p role="alert" className="text-destructive">
          {error}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex justify-center py-8" role="status">
        <Loader2
          className="h-6 w-6 animate-spin text-muted-foreground motion-reduce:animate-none"
          aria-hidden
        />
        <span className="sr-only">Loading the history</span>
      </div>
    );
  }

  if (data.items.length === 0) {
    return (
      <p className="py-4 text-sm text-muted-foreground">
        No role changes recorded yet.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <Table aria-busy={loading}>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Change</TableHead>
            {hidePerson ? null : <TableHead>Person</TableHead>}
            <TableHead>Role</TableHead>
            <TableHead>Jurisdiction</TableHead>
            <TableHead>Done by</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.map((entry) => {
            const context = actorContextLine(entry);
            return (
              <TableRow key={entry.id}>
                <TableCell className="whitespace-nowrap">
                  {formatTime(entry.timestamp)}
                </TableCell>
                <TableCell>
                  {/* The words carry the meaning; the colour is extra. */}
                  <Badge
                    as="span"
                    variant={roleChangeTone(entry.change)}
                    data-change={entry.change}
                  >
                    {describeRoleChange(entry.change)}
                  </Badge>
                </TableCell>
                {hidePerson ? null : (
                  <TableCell>{entry.target?.email ?? ""}</TableCell>
                )}
                <TableCell>{entry.role ? roleLabel(entry.role) : ""}</TableCell>
                <TableCell>{entry.jurisdiction ?? ""}</TableCell>
                <TableCell>
                  {actorLabel(entry)}
                  {context ? (
                    <span className="block text-xs text-muted-foreground">
                      {context}
                    </span>
                  ) : null}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <Pager
        page={page}
        pageSize={ROLE_HISTORY_PAGE_SIZE}
        total={data.total}
        onPage={setPage}
        disabled={loading}
      />
    </div>
  );
}

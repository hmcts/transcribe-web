"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { usePageTitle } from "@/hooks/use-page-title";
import { describeRefusal } from "@/lib/access/refusal-messages";
import {
  type AdminJurisdiction,
  fetchAdminJurisdictions,
} from "@/lib/admin-jurisdictions-api";
import {
  caseReferenceNameOf,
  nameDetail,
  STAGE_VARIANT,
  STAGE_WORDS,
  stageOf,
} from "@/lib/manage/jurisdictions";
import { ROUTES } from "@/lib/routes";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

/**
 * Manage > Jurisdictions (M-6, S-6.12; P:4087-4093): what each jurisdiction uses, how many
 * people it has and who sees it. The re-skin of the table of the live panel
 * (`components/admin/jurisdictions-panel.tsx`), with the same call (`fetchAdminJurisdictions`)
 * and the same permission rules: the People, Case reference and Who sees it columns and the
 * link to the Edit page only with `jurisdictions.manage`; Add jurisdiction only with
 * `jurisdiction.create`. A caller with only `jurisdiction.create` sees the list the API gives
 * them (the code and name).
 *
 * Not built, on purpose (D11, D12): the prototype's "Party names in lists" column and the
 * "Welsh" tag beside the name. Neither setting works yet, so neither is shown.
 *
 * The code is a link to the Edit page and the whole row also goes there when clicked. The
 * link is the accessible control: the row itself is not a Tab stop and has no role.
 */

export const JURISDICTIONS_HREF = `${ROUTES.manage}/jurisdictions`;
export const NEW_JURISDICTION_HREF = `${JURISDICTIONS_HREF}/new`;

/** The Edit page of one jurisdiction (manageother-18). */
export const jurisdictionHref = (code: string) =>
  `${JURISDICTIONS_HREF}/${encodeURIComponent(code)}`;

const MUTED = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";

export function JurisdictionsListPage() {
  const { can } = useAccess();
  const canManage = can("jurisdictions.manage");
  const canCreate = can("jurisdiction.create");
  const [rows, setRows] = useState<AdminJurisdiction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  usePageTitle("Jurisdictions");

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await fetchAdminJurisdictions());
    } catch (err) {
      setError(describeRefusal(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <h1
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight focus:outline-none"
          >
            Jurisdictions
          </h1>
          <p className={cn("mt-1.5 max-w-[660px]", MUTED)}>
            {canManage
              ? "What each jurisdiction shows, and who administers it."
              : "Who administers each jurisdiction."}
          </p>
        </div>
        {canCreate ? (
          <Button asChild>
            <Link href={NEW_JURISDICTION_HREF}>
              <Plus aria-hidden="true" />
              Add jurisdiction
            </Link>
          </Button>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="space-y-2 text-destructive">
          <p>{error}</p>
          <Button type="button" variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : rows === null ? (
        <LoadingState label="Loading jurisdictions…" lines={4} />
      ) : rows.length === 0 ? (
        <p className={MUTED}>There are no jurisdictions yet.</p>
      ) : (
        <JurisdictionsTable rows={rows} showDetail={canManage} />
      )}
    </div>
  );
}

function JurisdictionsTable({
  rows,
  showDetail,
}: {
  rows: AdminJurisdiction[];
  /** The columns and the link that need `jurisdictions.manage`. */
  showDetail: boolean;
}) {
  const router = useRouter();

  // The whole row is a target for the pointer; the link in it is the keyboard's and the
  // screen reader's. A click on the link, or on any control in the row, is not taken twice.
  function openRow(event: React.MouseEvent, code: string) {
    if (!showDetail) return;
    if (event.defaultPrevented || event.button !== 0) return;
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      (event.target as Element).closest("a, button, input, select, textarea")
    ) {
      return;
    }
    router.push(jurisdictionHref(code));
  }

  return (
    <div
      data-slot="jurisdictions-table"
      className="overflow-hidden rounded-[var(--bn-r-lg,0.5rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))]"
    >
      <Table>
        <TableCaption className="sr-only">Jurisdictions</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Name</TableHead>
            {showDetail ? <TableHead>Case reference</TableHead> : null}
            {showDetail ? <TableHead>People</TableHead> : null}
            {showDetail ? <TableHead>Who sees it</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const detail = nameDetail(row);
            const caseReference = caseReferenceNameOf(row);
            const stage = stageOf(row);
            return (
              <TableRow
                key={row.code}
                data-code={row.code}
                className={showDetail ? "cursor-pointer" : undefined}
                onClick={(event) => openRow(event, row.code)}
              >
                <TableRowHeader className="font-semibold">
                  {showDetail ? (
                    <Link
                      href={jurisdictionHref(row.code)}
                      className={cn(
                        "inline-flex min-h-6 min-w-6 items-center justify-center rounded-sm underline-offset-2 hover:underline",
                        FOCUS_RING
                      )}
                    >
                      {row.code}
                    </Link>
                  ) : (
                    row.code
                  )}
                </TableRowHeader>
                <TableCell>
                  {row.name}
                  {detail ? (
                    <span className={cn("block text-xs", MUTED)}>{detail}</span>
                  ) : null}
                </TableCell>
                {showDetail ? (
                  <TableCell className="text-sm">
                    {caseReference ? (
                      caseReference
                    ) : (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">Not set</span>
                      </>
                    )}
                  </TableCell>
                ) : null}
                {showDetail ? (
                  <TableCell className="text-sm">{row.member_count}</TableCell>
                ) : null}
                {showDetail ? (
                  <TableCell>
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <Badge as="span" variant={STAGE_VARIANT[stage]} dot>
                        {STAGE_WORDS[stage]}
                      </Badge>
                      {row.enabled ? null : (
                        // Disabled: its people cannot use it whatever the stage.
                        <Badge as="span" variant="outline">
                          Disabled
                        </Badge>
                      )}
                    </span>
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

"use client";

import { Badge } from "@/components/ui/badge";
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
import {
  CUTOVER_NOTE,
  fateVariant,
  SETTINGS_CUTOVER_SHIPPED,
  WORDING_MAP,
} from "@/lib/manage/wording-map";

/**
 * "What happened to “Screen wording”?" (M-8, S-6.12; P:4182-4189): a collapsed card, and inside
 * it a table of today's 16 fields and where each went. A row's header is the key's
 * description from the API with the key in monospace; then the value this jurisdiction has
 * stored today, then the badge and one line.
 *
 * The rows are the API's key list, so what the page shows is what the API still stores. The
 * developer note of P:4177 ("the API requires 6 of these ...") is not user copy and is not
 * here. Until each screen has moved to the new settings (manageother-23) a note says the
 * changes are on their way.
 */

const MUTED = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";

export function WordingMapPanel({
  code,
  wordingKeys,
  stored,
}: {
  code: string;
  /** `GET /admin/jurisdictions/wording-keys`: key to description. */
  wordingKeys: Record<string, string>;
  /** The jurisdiction's stored old wording (what it has today, not what is typed). */
  stored: Record<string, string>;
}) {
  const keys = Object.entries(wordingKeys);
  if (keys.length === 0) return null;
  return (
    <details
      data-slot="wording-map"
      className="mt-5 rounded-[var(--bn-r-lg,0.75rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))]"
    >
      <summary className="min-h-6 cursor-pointer px-6 py-4 font-semibold">
        What happened to “Screen wording”?{" "}
        <span className={`text-sm font-normal ${MUTED}`}>
          · today’s 16 fields, and where each went
        </span>
      </summary>
      <div className="px-6 pb-5">
        {SETTINGS_CUTOVER_SHIPPED ? null : (
          <p className={`mb-3 text-sm ${MUTED}`}>{CUTOVER_NOTE}</p>
        )}
        <Table>
          <TableCaption className="sr-only">
            Today’s screen wording and its replacement
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Today’s field</TableHead>
              <TableHead>{code}’s value today</TableHead>
              <TableHead>Now</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {keys.map(([key, description]) => {
              const value = (stored[key] ?? "").trim();
              const fate = WORDING_MAP[key];
              return (
                <TableRow key={key}>
                  <TableRowHeader className="font-medium">
                    {description}
                    <span
                      className={`block font-mono text-xs font-normal ${MUTED}`}
                    >
                      {key}
                    </span>
                  </TableRowHeader>
                  <TableCell className="text-sm">
                    {value ? (
                      value
                    ) : (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">Not set</span>
                      </>
                    )}
                  </TableCell>
                  <TableCell>
                    {fate ? (
                      <>
                        <Badge as="span" variant={fateVariant(fate[0])}>
                          {fate[0]}
                        </Badge>
                        {fate[1] ? (
                          <span className={`mt-1 block text-sm ${MUTED}`}>
                            {fate[1]}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">Not listed</span>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </details>
  );
}

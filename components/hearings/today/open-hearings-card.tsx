"use client";

import { Layers } from "lucide-react";
import Link from "next/link";
import { HearingParts } from "@/components/hearings/hearing-parts";
import { HearingStatusBadge } from "@/components/hearings/status-badge";
import { rowSubLine } from "@/lib/hearings/sub-line";
import {
  openHearingHref,
  type TodayLinkOptions,
  viewAllHref,
} from "@/lib/hearings/today";
import type { HearingListItem } from "@/lib/hearings/types";

// DIAAT-552a: "Your open hearings" (P:2203). Up to five hearings that are not
// Issued; each row is one link (reference, a sub-line, the three state icons,
// the status). Empty is a card of its own, also for a brand-new user (SD-hearings-7).

/** The sub-line: what the Hearings list says for the same row, then the date. */
function subLine(item: HearingListItem): string {
  const line = rowSubLine(item);
  return item.dateLabel ? `${line} · ${item.dateLabel}` : line;
}

export function OpenHearingsCard({
  open,
  total,
  links,
}: {
  /** Already chosen and ordered (lib/hearings/today.ts `openHearings`). */
  open: readonly HearingListItem[];
  /** Every hearing the user has, for "View all N hearings". */
  total: number;
  links: TodayLinkOptions;
}) {
  return (
    <section aria-labelledby="open-h">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="open-h" className="text-base font-semibold">
          Your open hearings
        </h2>
        <Link
          href={viewAllHref(links)}
          className="inline-flex min-h-6 items-center rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          View all {total} {total === 1 ? "hearing" : "hearings"}
        </Link>
      </div>
      <div className="rounded-xl border border-border bg-card text-card-foreground shadow-sm">
        {open.length > 0 ? (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {open.map((item) => (
              <li key={item.key}>
                <Link
                  href={openHearingHref(item, links)}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate font-medium">
                      {item.reference}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {subLine(item)}
                    </span>
                  </span>
                  <HearingParts item={item} />
                  <span className="w-full text-left sm:w-[150px] sm:text-right">
                    <HearingStatusBadge status={item.status} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="px-6 py-14 text-center">
            <div
              aria-hidden="true"
              className="mx-auto mb-3.5 grid size-[52px] place-items-center rounded-2xl bg-muted text-muted-foreground"
            >
              <Layers className="size-6" aria-hidden={true} />
            </div>
            <h3 className="text-base font-semibold">No open hearings</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Dictate or upload a recording to start one.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

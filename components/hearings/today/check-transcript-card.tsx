import { Eye } from "lucide-react";
import Link from "next/link";
import { accessibleNameOf, CHECKING_PASSAGES } from "@/lib/hearings/names";
import type { HearingListItem } from "@/lib/hearings/types";

// DIAAT-552b, D29 (P:2209): "Check the transcript", one row for each hearing
// whose transcript is ready and has passages to check. The prototype counts
// "words"; the API counts passages (`passages_to_check`, parity table 27), so
// the card says passages, the word the Recording icon of the list uses too.
// The eye icon is decoration: the heading says it in words. The card is an h3
// under the column's "Needs your attention" h2, like its neighbours.

export function passagesToCheck(count: number): string {
  return `${count} ${count === 1 ? "passage" : "passages"} to check`;
}

function passagesText(item: HearingListItem): string {
  const count = item.recording.reviewCount;
  if (typeof count === "number" && count > 0) return passagesToCheck(count);
  return item.recording.passagesPending
    ? CHECKING_PASSAGES
    : passagesToCheck(0);
}

export function CheckTranscriptCard({
  items,
  hearingHref,
}: {
  /** Hearings with `recording.reviewCount > 0` or a count still being worked out (lib/hearings/today-cards.ts `reviewItems`). */
  items: readonly HearingListItem[];
  /** The hearing's transcript. */
  hearingHref: (item: HearingListItem) => string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
      <h3 className="mb-2 flex items-center gap-2 text-base font-semibold">
        <Eye
          className="size-[17px] shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        Check the transcript
      </h3>
      <ul className="m-0 list-none divide-y divide-border p-0">
        {items.map((item) => (
          <li
            key={item.key}
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm"
          >
            <span className="min-w-0 break-words">
              <span className="font-semibold">{item.reference}</span>{" "}
              <span className="text-muted-foreground">
                · {passagesText(item)}
              </span>
            </span>
            <Link
              href={hearingHref(item)}
              className="inline-flex min-h-6 items-center rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Review <span className="sr-only">{accessibleNameOf(item)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

import { CircleAlert } from "lucide-react";
import Link from "next/link";
import type { HearingListItem } from "@/lib/hearings/types";

// DIAAT-552b: a recording that could not be transcribed (P:2209, `.notice.red`
// P:465-469). An icon and words, not colour alone. It is page content on
// load, so it is not role="alert". The link goes to the hearing page, where the
// live "View details" page shows the failure.

export function AttentionCard({
  item,
  href,
}: {
  item: HearingListItem;
  href: string;
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-sm text-foreground">
      <CircleAlert
        className="mt-0.5 size-4 shrink-0 text-destructive"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="break-words font-semibold">
          {item.reference}: the recording couldn&apos;t be transcribed.
        </p>
        {item.failureNote ? (
          <p className="mt-0.5 break-words">{item.failureNote}</p>
        ) : null}
        <Link
          href={href}
          className="mt-1.5 inline-block rounded-sm font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          See what to do <span className="sr-only">about {item.reference}</span>
        </Link>
      </div>
    </div>
  );
}

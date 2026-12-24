"use client";

import { Button } from "@/components/ui/button";

// DIAAT-548a (P:2269, `.pager` P:698). Several pages: First, Previous, "Page x
// of y (n hearings)", Next, Last. One page: "{n} of {m} hearings" (the
// prototype's footer lines about who can see the list are not shipped, D39).
// Disabled at the ends: this is navigation, not a submit (AC-X7's rule about
// submit buttons does not apply). The page moves focus to the h1 on any change.

export function HearingsPager({
  page,
  pages,
  total,
  overall,
  onPage,
}: {
  page: number;
  pages: number;
  /** Rows that match the filters. */
  total: number;
  /** Rows there are, whatever the filters. */
  overall: number;
  onPage: (page: number) => void;
}) {
  if (pages <= 1) {
    return (
      <p className="mt-3 text-xs text-muted-foreground">
        {total} of {overall} {overall === 1 ? "hearing" : "hearings"}
      </p>
    );
  }
  const atStart = page <= 1;
  const atEnd = page >= pages;
  return (
    <nav
      aria-label="Pages"
      className="mt-3 flex flex-wrap items-center justify-center gap-2"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={atStart}
        aria-label="First page"
        onClick={() => onPage(1)}
      >
        <span aria-hidden="true">«</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={atStart}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </Button>
      <span className="px-2 text-sm">
        Page {page} of {pages} ({total} {total === 1 ? "hearing" : "hearings"})
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={atEnd}
        onClick={() => onPage(page + 1)}
      >
        Next
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={atEnd}
        aria-label="Last page"
        onClick={() => onPage(pages)}
      >
        <span aria-hidden="true">»</span>
      </Button>
    </nav>
  );
}

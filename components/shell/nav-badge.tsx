"use client";

import { Badge } from "@/components/ui/badge";
import type { NavBadge as NavBadgeSlot } from "@/lib/shell/nav";

/**
 * The words for the count beside Manage, for a screen reader: "1 access request waiting", "3
 * access requests waiting".
 */
export function waitingRequestsLabel(count: number): string {
  return count === 1
    ? "1 access request waiting"
    : `${count} access requests waiting`;
}

/**
 * The small red count in the navigation (P:198, 1553). Only the slots the navigation model
 * names get one (`NavItem.badge`, which is set only for someone who may approve access), and
 * never for 0. The number is the visible text; the name is on the pill itself
 * (`role="img"`), so it is spoken as "3 access requests waiting" inside the link's name.
 *
 * `count` is the number (`usePendingRequestCount()`, which `NavLinks` reads once for the whole
 * list). `null` or `undefined` is "nothing to show".
 */
export function NavBadge({
  badge,
  count,
}: {
  badge: NavBadgeSlot;
  count?: number | null;
}) {
  const waiting = count ?? 0;
  if (
    badge !== "waitingRequests" ||
    !Number.isFinite(waiting) ||
    waiting <= 0
  ) {
    return null;
  }
  return (
    <>
      {/* A space for the link's name: "Manage 3 access requests waiting". */}{" "}
      <Badge
        as="span"
        variant="red"
        role="img"
        aria-label={waitingRequestsLabel(waiting)}
        data-nav-badge={badge}
        className="h-[18px] px-1.5 py-0 text-[11px] leading-none"
      >
        {waiting}
      </Badge>
    </>
  );
}

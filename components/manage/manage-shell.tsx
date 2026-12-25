"use client";

import type React from "react";
import {
  ManageNav,
  type ManageNavCounts,
} from "@/components/manage/manage-nav";
import { usePendingRequestCount } from "@/hooks/use-pending-request-count";
import { hasAnyManageSection } from "@/lib/manage/sections";
import { useAccess } from "@/providers/access";

/**
 * The Manage area's layout (S-6.1, P:3290-3312): a 240 px sidebar and a body column. It sits
 * inside the app's one `main` (it adds none) under the header, and uses `--chrome-top` for
 * the header's height, never a fixed 56 px, because the cookie banner changes it.
 *
 * The body is `max-width: 1080px`, with 32 / 36 px padding (20 / 14 px at 760 px and below,
 * where the grid is one column). `min-w-0` on both columns keeps a wide table from pushing the
 * page sideways: a table scrolls in its own region.
 *
 * The shell's minimum height uses `--header-h`, not `--chrome-top`: `--chrome-top` includes the
 * cookie banner's visible height, which shrinks as the page scrolls, so a short page would grow
 * under the person while they Tabbed to the footer and the browser would stop short of the Help
 * link (G-M7, seen in a browser: the page grew from 1001 to
 * 1070 px as the banner left the window).
 *
 * With nothing to manage (`admin.access` and no section) there is no sidebar to offer, so the
 * children (the "not available in your role" screen) fill the page.
 *
 * The badge slot on Access requests is filled here (manageother-6): this client component reads
 * the number of waiting requests with `usePendingRequestCount`, only for a caller who has
 * `access.approve`, so the server layout passes nothing.
 */
export function ManageShell({ children }: { children: React.ReactNode }) {
  const { can } = useAccess();
  const waitingRequests = usePendingRequestCount({
    enabled: can("access.approve"),
  });
  const counts: ManageNavCounts = {
    waitingRequests: waitingRequests ?? undefined,
  };
  if (!hasAnyManageSection(can)) return children;
  return (
    <div
      data-slot="manage-shell"
      className="grid min-h-[calc(100vh-var(--header-h))] grid-cols-[240px_minmax(0,1fr)] max-[760px]:grid-cols-1"
    >
      <ManageNav counts={counts} />
      <div
        data-slot="manage-body"
        className="min-w-0 max-w-[1080px] px-9 pb-[120px] pt-8 max-[760px]:px-3.5 max-[760px]:pb-[120px] max-[760px]:pt-5"
      >
        {children}
      </div>
    </div>
  );
}

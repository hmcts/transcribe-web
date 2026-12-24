"use client";

import { FileText, List, Mic, Waves } from "lucide-react";
import Link from "next/link";
import { useWorkspaceExtras } from "@/components/workspace/extras-context";
import { badgeFor, TabBadge } from "@/components/workspace/tab-badges";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useNow } from "@/lib/recording/use-now";
import { cn } from "@/lib/utils";
import { TAB_LABELS, tabHref, type WorkspaceTab } from "@/lib/workspace/tabs";

const ICONS: Record<WorkspaceTab, typeof Mic> = {
  transcript: Waves,
  notes: Mic,
  decision: FileText,
  details: List,
};

/**
 * The parts of a hearing (S-3.1): a navigation of real links, one per tab that applies, the
 * open one marked `aria-current="page"`. Links, not ARIA tabs, because each tab is an address
 * (prototype line 2356, the epic's "aria-current/selected state"), so Tab reaches each, Enter
 * follows it, and a new tab or a copied link works. Focus stays on the link that was used.
 */
export function TabNav({
  hearingId,
  tabs,
  current,
}: {
  hearingId: string;
  tabs: readonly WorkspaceTab[];
  current: WorkspaceTab;
}) {
  const hearing = useWorkspace()?.hearing ?? null;
  const { detailsMissing } = useWorkspaceExtras();
  const now = useNow();
  return (
    <nav
      aria-label="Parts of this hearing"
      // The route focus (components/shell/route-focus.tsx) leaves focus here on a tab change.
      data-keep-focus=""
      // At 760 px and under the tabs stay on one line and scroll inside this region, not the page
      // (AC-X10); each link is still a tab stop and scrolls into view when focused.
      className="flex flex-wrap gap-1 border-b border-border max-[761px]:flex-nowrap max-[761px]:relative max-[761px]:overflow-x-auto max-[761px]:overscroll-x-contain max-[761px]:pb-px"
    >
      {tabs.map((tab) => {
        const Icon = ICONS[tab];
        const on = tab === current;
        const badge = badgeFor(tab, { hearing, detailsMissing, now });
        return (
          <Link
            key={tab}
            href={tabHref(hearingId, tab)}
            aria-current={on ? "page" : undefined}
            data-tab={tab}
            data-bn-plain=""
            className={cn(
              "-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium no-underline",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              // Inside the scrolling strip an outer ring would be clipped: draw it inside the link.
              "max-[761px]:focus-visible:-outline-offset-2",
              on
                ? "border-[color:var(--bn-accent,hsl(var(--primary)))] text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
            {TAB_LABELS[tab]}
            {/* The space keeps the link's name "Details 2 missing", not "Details2 missing". */}
            {badge ? (
              <>
                {" "}
                <TabBadge badge={badge} />
              </>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

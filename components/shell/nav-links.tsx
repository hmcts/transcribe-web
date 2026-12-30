"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavBadge } from "@/components/shell/nav-badge";
import { FOCUS_RING } from "@/components/ui/focus";
import { usePendingRequestCount } from "@/hooks/use-pending-request-count";
import { homeFor, type NavItem, navItemsFor } from "@/lib/shell/nav";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";
import {
  useDictationEnabled,
  useRedesignFlag,
} from "@/providers/runtime-flags";
import { useTranscripts } from "@/providers/transcripts";

/**
 * What the top bar and the Menu offer (DIAAT-550b), from permissions and flags only: the
 * model is `navItemsFor` (lib/shell/nav.ts); this reads the live providers for its input.
 *
 * `hideNavLinks` is the live rule, unchanged: while a session is live (dictation in progress,
 * a recording or upload being handled) the links are not rendered at all, because a
 * client-side navigation would unmount the session and the provider's beforeunload and popstate
 * guards do not catch `<Link>` clicks. Do not relax it until the workspace has a leave guard.
 * `hideSwitcher` adds "an upload is being processed" (DIAAT-332), as live.
 */
export function useShellNav(): {
  items: NavItem[];
  hideNavLinks: boolean;
  hideSwitcher: boolean;
  homeHref: string;
} {
  const { isRecording, selectedRecordingMode, isProcessingTranscription } =
    useTranscripts();
  const { can, assignments } = useAccess();
  const { hasHearingRecordings, wording } = useJurisdiction();
  const dictationEnabled = useDictationEnabled();
  const named = {
    redesign_today: useRedesignFlag("redesign_today"),
    redesign_hearings: useRedesignFlag("redesign_hearings"),
    redesign_manage: useRedesignFlag("redesign_manage"),
    live_translation: useRedesignFlag("live_translation"),
  } as Record<string, boolean>;
  const flag = (name: string) => named[name] ?? false;

  const hideNavLinks = Boolean(selectedRecordingMode) || isRecording;
  const hideSwitcher = hideNavLinks || Boolean(isProcessingTranscription);
  const items = hideNavLinks
    ? []
    : navItemsFor({
        can,
        dictationEnabled,
        hasHearingRecordings,
        recordingsLabel: wording("nav.recordings"),
        flag,
      });

  return {
    items,
    hideNavLinks,
    hideSwitcher,
    homeHref: homeFor({ can, assignments, flag }),
  };
}

/** The class of one navigation link: P:190-194 and the line under the current one (P:943). */
const LINK_CLASS = cn(
  "inline-flex items-center gap-[7px] rounded-lg px-[11px] py-1.5 text-[14px] font-[weight:540] no-underline",
  // 761 to 960 px: the bar is crowded, so the links sit closer (P:932-936).
  "min-[761px]:max-[960px]:px-2",
  "text-[color:var(--bn-text-2)] hover:bg-[color:var(--bn-surface-2)] hover:text-[color:var(--bn-text)]",
  // The current page: a surface, the stronger text, and a 2 px line in the text colour, so it
  // shows without colour; in forced colours see the underline below.
  "aria-[current=page]:bg-[color:var(--bn-surface-3)] aria-[current=page]:text-[color:var(--bn-text)] aria-[current=page]:shadow-[inset_0_-2px_0_currentColor]",
  // Forced colours strip box-shadow and backgrounds, so the same item is underlined there
  // (text decoration survives, in the system text colour).
  "forced-colors:aria-[current=page]:underline forced-colors:aria-[current=page]:decoration-2 forced-colors:aria-[current=page]:underline-offset-4",
  FOCUS_RING
);

/**
 * The main navigation: `<nav aria-label="Main">`, one link per item, the current one marked
 * `aria-current="page"`. Renders nothing at all when there are no items (a live session, or
 * someone with nothing to open), so there is no empty landmark.
 *
 * `counts` gives the number for a badge slot; without it the count of waiting access requests is
 * read here (`usePendingRequestCount`, only for someone who may approve access).
 */
export function NavLinks({
  className,
  orientation = "row",
  onNavigate,
  counts,
}: {
  className?: string;
  orientation?: "row" | "column";
  /** Called with the link's href when a link is followed (the Menu closes). */
  onNavigate?: (href: string) => void;
  counts?: { waitingRequests?: number };
}) {
  const { items } = useShellNav();
  const pathname = usePathname();
  const asksForWaiting =
    counts?.waitingRequests === undefined &&
    items.some((item) => item.badge === "waitingRequests");
  const waitingRequests = usePendingRequestCount({ enabled: asksForWaiting });
  if (items.length === 0) return null;

  return (
    <nav aria-label="Main" className={className}>
      <ul
        className={cn(
          "m-0 flex list-none gap-0.5 p-0",
          orientation === "column" ? "flex-col" : "flex-row items-center"
        )}
      >
        {items.map((item) => {
          const current = item.matches(pathname);
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                onClick={() => onNavigate?.(item.href)}
                data-nav-id={item.id}
                className={cn(
                  LINK_CLASS,
                  orientation === "column" && "w-full min-h-9"
                )}
              >
                {item.label}
                {item.badge && (
                  <NavBadge
                    badge={item.badge}
                    count={counts?.[item.badge] ?? waitingRequests}
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

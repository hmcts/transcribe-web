"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/focus";
import { Skeleton } from "@/components/ui/skeleton";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";
import type { ManageSection } from "@/lib/manage/sections";
import cn from "@/lib/utils";

/**
 * The card of the Overview (P:280-285): padding 18, radius 14, a 1 px border, a 38 px icon
 * tile, and a lift of 1 px with a deeper shadow on hover. Reduced motion: no transform, no
 * transition (AC-X12). The border stays in forced colours (AC-X11).
 */
const CARD_CLASS = cn(
  "flex h-full flex-col gap-3.5 rounded-[var(--bn-r-lg,14px)] border p-[18px] text-left no-underline",
  "border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--card)))]",
  "text-[color:var(--bn-text,hsl(var(--foreground)))] shadow-[var(--bn-shadow-1,none)]",
  "forced-colors:border-[CanvasText]"
);

const LINK_CARD_CLASS = cn(
  CARD_CLASS,
  "transition-[border-color,box-shadow,transform] motion-reduce:transition-none",
  "hover:-translate-y-px hover:border-[color:var(--bn-border-strong,hsl(var(--border)))] hover:shadow-[var(--bn-shadow-2,none)]",
  "motion-reduce:hover:translate-y-0",
  FOCUS_RING
);

function IconTile({ section }: { section: ManageSection }) {
  const Icon = section.icon;
  return (
    <span
      aria-hidden="true"
      className="grid size-[38px] shrink-0 place-items-center rounded-[11px] bg-[color:var(--bn-surface-2,hsl(var(--muted)))] text-[color:var(--bn-text,hsl(var(--foreground)))] forced-colors:border forced-colors:border-[CanvasText]"
    >
      <Icon className="size-[19px]" />
    </span>
  );
}

export interface OverviewTileProps {
  section: ManageSection;
  /** The tile's heading and muted line, once the data is in. */
  heading?: string;
  line?: string | null;
  /** Shows the "To do" badge. */
  attention?: boolean;
  status: "loading" | "ready" | "error";
  onRetry?: () => void;
}

/**
 * One tile of the Overview (S-6.1, P:3317-3329).
 * - ready: the whole card is one link to the section; its name is the heading plus the line
 *   (and "To do" when it needs attention: the words, not colour alone).
 * - loading: a skeleton with `role="status"` and a hidden "Loading ...".
 * - error: "Could not load this." with a Try again button inside the card, not inside a link;
 *   the message is `role="alert"`.
 */
/**
 * A tile that is still loading. Not `aria-busy`: that on a live region holds its announcements
 * back. The status is on the page empty and given its words after mount (WCAG 4.1.3).
 */
function LoadingTile({ section }: { section: ManageSection }) {
  const said = useStatusAfterMount(`Loading ${section.label}`);
  return (
    <div role="status" data-overview-tile={section.id} className={CARD_CLASS}>
      <span className="sr-only">{said}</span>
      <IconTile section={section} />
      <div className="flex flex-col gap-2" aria-hidden="true">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="w-full" />
      </div>
    </div>
  );
}

export function OverviewTile({
  section,
  heading,
  line,
  attention = false,
  status,
  onRetry,
}: OverviewTileProps) {
  if (status === "loading") {
    return (
      <li>
        <LoadingTile section={section} />
      </li>
    );
  }

  if (status === "error") {
    return (
      <li>
        <div data-overview-tile={section.id} className={CARD_CLASS}>
          <IconTile section={section} />
          <div className="flex flex-col gap-1">
            <span className="text-[15px] font-[weight:620]">
              {section.label}
            </span>
            <span
              role="alert"
              className="text-[13.5px] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
            >
              Could not load this.
            </span>
          </div>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li>
      <Link
        href={section.href}
        data-overview-tile={section.id}
        className={LINK_CARD_CLASS}
      >
        <span className="flex items-start justify-between gap-2">
          <IconTile section={section} />
          {attention ? (
            <Badge as="span" variant="amber" dot>
              To do
            </Badge>
          ) : null}
        </span>
        <span className="flex flex-col gap-1">
          <span className="text-[15px] font-[weight:620]">{heading}</span>
          {line ? (
            <span className="text-[13.5px] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
              {line}
            </span>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

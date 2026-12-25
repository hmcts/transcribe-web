"use client";

import { Globe, House } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId } from "react";
import { useManageDrafts } from "@/components/manage/manage-draft-context";
import { Badge } from "@/components/ui/badge";
import { FOCUS_RING } from "@/components/ui/focus";
import { useManageJurisdiction } from "@/hooks/use-manage-jurisdiction";
import {
  type ManageSection,
  sectionOfPath,
  sectionsFor,
} from "@/lib/manage/sections";
import { ROUTES } from "@/lib/routes";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

/**
 * Numbers for the badge slots. `ManageShell` supplies `waitingRequests` (the access requests
 * waiting for this person); without a number, or with 0, no badge shows. This file does not
 * read the count itself.
 */
export interface ManageNavCounts {
  waitingRequests?: number;
}

/** A link of the sidebar (P:437-446): 14 px, weight 530, a 1 px ring on the current one. */
const LINK_CLASS = cn(
  "flex items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-[6px] text-[14px] font-[weight:530] no-underline",
  "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]",
  "hover:bg-[color:var(--bn-surface-2,hsl(var(--accent)))] hover:text-[color:var(--bn-text,hsl(var(--foreground)))]",
  // The current page: a surface, the stronger text and a ring, so it does not rest on
  // background alone (AC-X11). `aria-current` carries it for a screen reader.
  "aria-[current=page]:bg-[color:var(--bn-surface,hsl(var(--card)))] aria-[current=page]:text-[color:var(--bn-text,hsl(var(--foreground)))]",
  "aria-[current=page]:border-[color:var(--bn-border,hsl(var(--border)))]",
  // Forced colours strip backgrounds and shadows: the border stays, in the system colour.
  "forced-colors:aria-[current=page]:border-[CanvasText]",
  FOCUS_RING
);

/** A group label (P:437-446): 11.5 px, weight 650, upper case, the third text colour. */
const GROUP_CLASS =
  "flex items-center gap-1.5 px-2.5 pb-1.5 pt-4 text-[11.5px] font-[weight:650] uppercase tracking-[.04em] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]";

/** The code chip, as the header's (decoration: the name beside it is the text). */
function CodeChip({ code }: { code: string }) {
  return (
    <span
      aria-hidden="true"
      className="rounded-[5px] bg-[color:var(--bn-accent-soft,hsl(var(--muted)))] px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-[.04em] text-[color:var(--bn-accent-text,hsl(var(--foreground)))]"
    >
      {code}
    </span>
  );
}

function SectionLink({
  section,
  current,
  count,
  unsaved,
}: {
  section: ManageSection;
  current: boolean;
  count?: number;
  unsaved: boolean;
}) {
  const Icon = section.icon;
  return (
    <li>
      <Link
        href={section.href}
        aria-current={current ? "page" : undefined}
        className={LINK_CLASS}
      >
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        <span>{section.label}</span>
        {unsaved ? (
          <>
            {/* A dot you can see and the words a screen reader hears: not colour alone. */}
            <span
              aria-hidden="true"
              data-manage-unsaved=""
              className="size-1.5 shrink-0 rounded-full bg-[color:var(--bn-warning,currentColor)] forced-colors:bg-[CanvasText]"
            />
            <span className="sr-only">(unsaved changes)</span>
          </>
        ) : null}
        {section.id === "requests" && count && count > 0 ? (
          // The slot `ManageShell` fills (P:3305). Its name is the words, not just the number.
          <Badge
            as="span"
            variant="red"
            role="img"
            aria-label={`${count} waiting`}
            data-nav-badge="waitingRequests"
            className="ml-auto h-[19px] px-1.5 py-0 text-[11px] leading-none"
          >
            {count}
          </Badge>
        ) : null}
      </Link>
    </li>
  );
}

/**
 * The Manage sidebar (S-6.1, P:3290-3312): `<nav aria-label="Manage">` (the header's is
 * "Main"), Overview first, then the sections of this jurisdiction, then the whole service's,
 * each group under a label (a `p` that names its list, not a heading: the sidebar comes before
 * the page's one `h1`, and the page's headings should start there). Only what the permissions
 * allow (`sectionsFor`); a group with nothing in it is not drawn. The current link has `aria-current="page"`; an item page
 * (`/manage/requests/<id>`) keeps its section current.
 *
 * Where the address names a section the person cannot use, or none at all, the body shows
 * the Overview, so Overview is the current link then.
 */
export function ManageNav({ counts }: { counts?: ManageNavCounts }) {
  const { can } = useAccess();
  const pathname = usePathname();
  const jurisdiction = useManageJurisdiction();
  const { hasDraft } = useManageDrafts();
  const jurisdictionLabelId = useId();
  const serviceLabelId = useId();

  const sections = sectionsFor(can);
  const here = pathname ? sectionOfPath(pathname) : undefined;
  const currentId = sections.find((section) => section.id === here?.id)?.id;
  const ofJurisdiction = sections.filter((s) => s.scope === "jurisdiction");
  const ofService = sections.filter((s) => s.scope === "service");

  const list = (items: ManageSection[], labelledBy: string) => (
    <ul aria-labelledby={labelledBy} className="flex flex-col gap-0.5">
      {items.map((section) => (
        <SectionLink
          key={section.id}
          section={section}
          current={section.id === currentId}
          count={
            section.id === "requests" ? counts?.waitingRequests : undefined
          }
          unsaved={
            (section.id === "jurisdictions" || section.id === "templates") &&
            hasDraft(section.id)
          }
        />
      ))}
    </ul>
  );

  return (
    <nav
      aria-label="Manage"
      data-slot="manage-nav"
      className={cn(
        // 240 px, sticky under the header and scrolling on its own (P:437-446); one column,
        // static, with a bottom border at 760 px and below.
        "sticky top-[var(--chrome-top)] h-[calc(100vh-var(--chrome-top))] overflow-y-auto border-r px-3 py-[22px]",
        "scroll-pt-[calc(var(--chrome-top)_+_1.5rem)]",
        "border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-bg,hsl(var(--background)))]",
        "max-[760px]:static max-[760px]:h-auto max-[760px]:overflow-visible max-[760px]:border-b max-[760px]:border-r-0 max-[760px]:px-2.5 max-[760px]:py-3.5"
      )}
    >
      <ul>
        <li>
          <Link
            href={ROUTES.manage}
            aria-current={currentId ? undefined : "page"}
            className={LINK_CLASS}
          >
            <House className="size-4 shrink-0" aria-hidden="true" />
            <span>Overview</span>
          </Link>
        </li>
      </ul>
      {ofJurisdiction.length > 0 ? (
        <div>
          <p
            id={jurisdictionLabelId}
            data-manage-group="jurisdiction"
            className={GROUP_CLASS}
          >
            {jurisdiction ? <CodeChip code={jurisdiction.code} /> : null}
            <span>{jurisdiction?.name ?? "This jurisdiction"}</span>
          </p>
          {list(ofJurisdiction, jurisdictionLabelId)}
        </div>
      ) : null}
      {ofService.length > 0 ? (
        <div>
          <p
            id={serviceLabelId}
            data-manage-group="service"
            className={GROUP_CLASS}
          >
            <Globe className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Whole service</span>
          </p>
          {list(ofService, serviceLabelId)}
        </div>
      ) : null}
    </nav>
  );
}

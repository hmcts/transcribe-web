"use client";

import { Info } from "lucide-react";
import type React from "react";
import { Notice } from "@/components/ui/notice";
import { useManageJurisdiction } from "@/hooks/use-manage-jurisdiction";
import type { ManageSection } from "@/lib/manage/sections";
import cn from "@/lib/utils";

/**
 * What the denied notice says (P:3290-3297). A section of this jurisdiction names the
 * jurisdiction; a whole-service section does not. With no jurisdiction to name (a context
 * with none) the shorter wording is used for either.
 */
export function deniedMessage(
  section: Pick<ManageSection, "label" | "scope">,
  jurisdictionName: string | null
): string {
  const where =
    section.scope === "jurisdiction" && jurisdictionName
      ? ` in ${jurisdictionName}`
      : "";
  return `You don’t have access to ${section.label}${where}. Ask an administrator if you need it.`;
}

/** An address under /manage that is no section. */
export const NO_PAGE_MESSAGE =
  "There’s no page at that address. Choose a section from the list.";

/**
 * The amber notice above a Manage body: an info icon and words, `role="status"` (the Notice
 * rule for amber), so it is not colour alone (AC-X11). It keeps a border in forced colours.
 * Not an error: nothing has gone wrong, the address is not one this role can use.
 */
export function ManageNotice({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Notice
      variant="amber"
      icon={<Info />}
      data-manage-notice=""
      className={cn(
        "mb-6 border border-transparent forced-colors:border-[CanvasText]",
        className
      )}
    >
      {children}
    </Notice>
  );
}

/** "You don't have access to {Section} in {jurisdiction}. Ask an administrator if you need it." */
export function SectionDeniedNotice({ section }: { section: ManageSection }) {
  const jurisdiction = useManageJurisdiction();
  return (
    <ManageNotice>
      {deniedMessage(section, jurisdiction?.name ?? null)}
    </ManageNotice>
  );
}

/** "There's no page at that address. Choose a section from the list." */
export function NoPageNotice() {
  return <ManageNotice>{NO_PAGE_MESSAGE}</ManageNotice>;
}

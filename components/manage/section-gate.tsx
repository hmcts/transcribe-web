"use client";

import type React from "react";
import {
  NoPageNotice,
  SectionDeniedNotice,
} from "@/components/manage/manage-notice";
import { ManageOverview } from "@/components/manage/overview";
import { usePageTitle } from "@/hooks/use-page-title";
import { canUseSection, type ManageSection } from "@/lib/manage/sections";
import { useAccess } from "@/providers/access";

/**
 * Children only if the active context can use `section` (`lib/manage/sections.ts`); else the
 * denied notice and then the Overview, at the same address (a link from an email, or an
 * address typed, that this role cannot use: S-6.1, DIAAT-398). Not an error, and it says
 * nothing about what is behind the address. The API still answers 403 to every call the
 * section would make: this decides what is shown, not what is allowed.
 */
export function SectionGate({
  section,
  children,
}: {
  section: ManageSection;
  children: React.ReactNode;
}) {
  const { can } = useAccess();
  if (canUseSection(section, can)) return children;
  return <Denied section={section} />;
}

function Denied({ section }: { section: ManageSection }) {
  // The page shows the Overview, so its title is the Overview's.
  usePageTitle("Manage");
  return (
    <>
      <SectionDeniedNotice section={section} />
      <ManageOverview />
    </>
  );
}

/** An address under /manage that names no section: the notice, then the Overview. */
export function NoSuchPage() {
  usePageTitle("Page not found");
  return (
    <>
      <NoPageNotice />
      <ManageOverview />
    </>
  );
}

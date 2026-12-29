"use client";

import { useParams } from "next/navigation";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

/**
 * The Content lists page for `app/manage/lists/layout.tsx`, which reads the list's id from the
 * address. It is in the layout, not in the two pages, on purpose: Next gives every page segment
 * (and every value of a dynamic segment) its own key, so a page that held the lists would mount
 * again, load every list again and lose its focus intent and status line each time a list was
 * picked, added or deleted. A layout stays mounted while the address under it changes.
 */
export function ManageListsRoute() {
  const { listId } = useParams<{ listId?: string }>();
  return <ManageSectionPage id="lists" itemId={listId} />;
}

import type React from "react";
import { ManageListsRoute } from "@/components/manage/content-lists-route";

// Content lists keep their state here, above the two pages (`/manage/lists` and
// `/manage/lists/<id>`), so choosing, adding or deleting a list does not mount the page again
// (see `ManageListsRoute`). The pages only name the address and the title.
export default function ListsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <ManageListsRoute />
      {children}
    </>
  );
}

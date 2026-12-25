import type { Metadata } from "next";
import { NoSuchPage } from "@/components/manage/section-gate";

export const metadata: Metadata = { title: "Page not found" };

// An address under /manage that is no page (`/manage/a/b`, `/manage/anything`): the notice and
// the Overview, inside the Manage shell, so the sidebar is there to choose from (S-6.1).
// lib/page-routes.ts lists this as `/manage/:id`, so nothing typed into it reaches telemetry.
export default function ManageNoSuchPage() {
  return <NoSuchPage />;
}

import type { Metadata } from "next";
import { ManageOverview } from "@/components/manage/overview";

export const metadata: Metadata = { title: "Manage" };

export default function ManagePage() {
  return <ManageOverview />;
}

import type { Metadata } from "next";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

export const metadata: Metadata = { title: "All accounts" };

export default function Page() {
  return <ManageSectionPage id="accounts" />;
}

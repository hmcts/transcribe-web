import type { Metadata } from "next";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

export const metadata: Metadata = { title: "People" };

export default function Page() {
  return <ManageSectionPage id="people" />;
}

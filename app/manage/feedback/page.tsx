import type { Metadata } from "next";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

export const metadata: Metadata = { title: "Feedback" };

export default function Page() {
  return <ManageSectionPage id="feedback" />;
}

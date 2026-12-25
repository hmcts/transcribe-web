import type { Metadata } from "next";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

// The tab title is the page's own ("Add a jurisdiction", with "Error: " in front while the
// form shows errors), set by the page; this is the title until it has loaded.
export const metadata: Metadata = { title: "Jurisdictions" };

export default function Page() {
  return <ManageSectionPage id="jurisdictions" mode="new" />;
}

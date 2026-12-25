import type { Metadata } from "next";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

export const metadata: Metadata = { title: "Jurisdictions" };

interface PageProps {
  params: Promise<{ code: string }>;
}

export default async function Page({ params }: PageProps) {
  const { code } = await params;
  return <ManageSectionPage id="jurisdictions" itemId={code} />;
}

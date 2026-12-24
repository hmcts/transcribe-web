import type { Metadata } from "next";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

export const metadata: Metadata = { title: "Access requests" };

interface PageProps {
  params: Promise<{ requestId: string }>;
}

export default async function Page({ params }: PageProps) {
  const { requestId } = await params;
  return <ManageSectionPage id="requests" itemId={requestId} />;
}

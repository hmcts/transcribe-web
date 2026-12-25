import type { Metadata } from "next";
import { UploadPage } from "@/components/admin/templates/upload-page";

export const metadata: Metadata = { title: "Upload a Word template" };

export default function Page() {
  return <UploadPage />;
}

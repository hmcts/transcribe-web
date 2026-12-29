import { redirect } from "next/navigation";
import { templateHref } from "@/lib/template-routes";

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// `/admin/templates/<id>` has no page of its own: a template opens on its Fields step.
export default async function Page({
  params,
}: {
  params: Promise<{ templateId: string }>;
}) {
  const { templateId } = await params;
  redirect(templateHref(decoded(templateId), "fields"));
}

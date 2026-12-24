import type React from "react";
import { TemplateRoute } from "@/components/admin/templates/template-route";

// The frame of a template's pages (DIAAT-563): the breadcrumb, the header, the notices and
// the steps, and the guards, once for Fields, Preview and Publish. What the pages share
// (the open template, the editor's working copy) is in the provider one layout up, so it
// survives a step change.
export default function TemplateLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <TemplateRoute>{children}</TemplateRoute>;
}

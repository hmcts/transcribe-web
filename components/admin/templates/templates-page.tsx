"use client";

import { TemplateList } from "@/components/admin/templates/template-list";
import { TemplatesAvailable } from "@/components/admin/templates/template-states";
import { useTemplateTitle } from "@/hooks/use-template-title";

/**
 * `/admin/templates` (DIAAT-563): the page and its states. The list itself (stage, sign-off,
 * set-up, "Start from a shared template") is `TemplateList` (templates-14).
 */
export function TemplatesPage() {
  useTemplateTitle("Templates");
  return (
    <TemplatesAvailable heading="Templates">
      <TemplateList />
    </TemplatesAvailable>
  );
}

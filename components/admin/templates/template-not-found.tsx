"use client";

import Link from "next/link";
import { PageHeading } from "@/components/admin/templates/template-states";
import { useTemplateTitle } from "@/hooks/use-template-title";
import { templatesHref } from "@/lib/template-routes";

/**
 * A template page for a template that is not in this jurisdiction (DIAAT-563, P-13): a
 * bookmark, a pasted link, or the back button after a switch. A template belongs to one
 * jurisdiction, so it is not shown here. It is not what the switch itself lands on: that goes
 * to the list (`landingAfterSwitch`).
 */
export function TemplateNotFound({
  jurisdictionName,
}: {
  jurisdictionName: string | null;
}) {
  useTemplateTitle("Template not found");
  return (
    <div className="space-y-3">
      <PageHeading>Template not found</PageHeading>
      <p className="text-muted-foreground">
        This template is not in {jurisdictionName ?? "this jurisdiction"}.
        Choose one from the list.
      </p>
      <p>
        <Link
          href={templatesHref()}
          className="font-medium underline underline-offset-2"
        >
          Go to the templates list
        </Link>
      </p>
    </div>
  );
}

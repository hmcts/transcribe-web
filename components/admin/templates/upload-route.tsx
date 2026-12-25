"use client";

import Link from "next/link";
import {
  PageHeading,
  TemplatesAvailable,
} from "@/components/admin/templates/template-states";
import { useTemplateTitle } from "@/hooks/use-template-title";
import { templatesHref } from "@/lib/template-routes";

const TITLE = "Upload a Word template";

/**
 * `/admin/templates/new` (DIAAT-563): the page's frame, its title and states. What is on it (the
 * guidance, the file, what was found, the form) is `UploadPage` (unit 15), drawn as `children`.
 * It does not read the list, so it opens at once.
 */
export function UploadRoute({
  children,
  error = false,
}: {
  children?: React.ReactNode;
  /** The page shows an error summary: the tab title starts "Error: ". */
  error?: boolean;
}) {
  useTemplateTitle(TITLE, error);
  return (
    <TemplatesAvailable heading={TITLE} needList={false}>
      <div className="space-y-4">
        <nav aria-label="Breadcrumb">
          <p className="text-sm">
            <Link
              href={templatesHref()}
              className="text-muted-foreground underline-offset-2 hover:underline"
            >
              Templates
            </Link>
          </p>
        </nav>
        <PageHeading>{TITLE}</PageHeading>
        {children}
      </div>
    </TemplatesAvailable>
  );
}

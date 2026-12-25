"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type React from "react";
import { DeleteTemplateAction } from "@/components/admin/templates/delete-template-dialog";
import { HistoryAction } from "@/components/admin/templates/history-drawer";
import { ReplaceFileAction } from "@/components/admin/templates/replace-file";
import { StageBadge } from "@/components/admin/templates/stage-badge";
import { PageHeading } from "@/components/admin/templates/template-states";
import { VersionNotice } from "@/components/admin/templates/version-notice";
import { Badge } from "@/components/ui/badge";
import { useVersionState } from "@/hooks/use-template-versioning";
import {
  type TemplateStep,
  templateHref,
  templatesHref,
} from "@/lib/template-routes";
import type { AdminTemplate } from "@/lib/templates-api";
import { cn } from "@/lib/utils";

/** The three steps, in order (prototype `stepsNav`). */
export const TEMPLATE_STEPS: { step: TemplateStep; label: string }[] = [
  { step: "fields", label: "Fields" },
  { step: "preview", label: "Preview" },
  { step: "publish", label: "Publish" },
];

/** The step an address is on: the last part of the path, else Fields. */
export function stepOf(pathname: string | null): TemplateStep {
  const last = (pathname ?? "")
    .split(/[?#]/)[0]
    .split("/")
    .filter(Boolean)
    .pop();
  return TEMPLATE_STEPS.find((each) => each.step === last)?.step ?? "fields";
}

/**
 * The API gives the version's number as `version_number` once the API units have landed (SD-3,
 * SD-24); until then only the opaque `version` token, which is not a number to show.
 */
export function versionNumberOf(template: AdminTemplate): number | null {
  const n = template.version_number;
  return typeof n === "number" ? n : null;
}

/** `{file} · version {n} · {service or "all services"}{ · copied from {name}}` (prototype line 3369). */
export function subLineOf(template: AdminTemplate): string {
  const version = versionNumberOf(template);
  return [
    template.file_name,
    version === null ? null : `version ${version}`,
    template.service ? template.service : "all services",
    template.started_from ? `copied from ${template.started_from.name}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

/**
 * The frame of a template's three pages (DIAAT-563 T-4, D37 frame only): the breadcrumb, the
 * `h1` with the stage, the sub line, the header actions, the notices and the steps. It is in the
 * layout, so it stays while the step changes, and so does what the provider holds.
 *
 * The header holds the **History** button (unit 24: `HistoryAction`, the drawer of every
 * saved version and Go back), **Upload a new file** (unit 23: `ReplaceFileAction`), then
 * `actions` (nothing yet), and
 * "Delete template…" (unit 22: `DeleteTemplateAction`, a ghost danger button, always last and
 * never next to Save, AC-X13). The notice about a version in progress, or the quiet line of a
 * Live template, is drawn here under `template_versioning` (unit 25: `VersionNotice`);
 * `notices` is for any other notice a unit adds after it.
 */
export function TemplateFrame({
  template,
  actions,
  notices,
  children,
}: {
  template: AdminTemplate;
  actions?: React.ReactNode;
  notices?: React.ReactNode;
  children: React.ReactNode;
}) {
  const step = stepOf(usePathname());
  // Under `template_versioning` (unit 25): the notice of a version in progress, or the quiet line
  // of a Live template.
  const versionState = useVersionState(template);
  return (
    <div className="space-y-4" data-slot="template-frame">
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

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PageHeading className="break-words">{template.name}</PageHeading>
            <StageBadge stage={template.stage} />
          </div>
          <p className="text-sm text-muted-foreground">{subLineOf(template)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <HistoryAction template={template} />
          <ReplaceFileAction template={template} />
          {actions}
          {/* Last, apart from Save (which is in the steps, never here): AC-X13. */}
          <DeleteTemplateAction template={template} />
        </div>
      </header>

      {versionState || notices ? (
        <div className="space-y-3">
          {versionState ? (
            <VersionNotice template={template} state={versionState} />
          ) : null}
          {notices}
        </div>
      ) : null}

      <nav aria-label="Set up steps">
        <ol className="flex flex-wrap gap-1.5">
          {TEMPLATE_STEPS.map(({ step: each, label }, index) => {
            const current = each === step;
            const toFix = each === "fields" ? template.problems.length : 0;
            return (
              <li key={each}>
                <Link
                  href={templateHref(template.id, each)}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-8 items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13.5px] font-medium no-underline",
                    current
                      ? "border-foreground bg-foreground text-background"
                      : "bg-background text-muted-foreground hover:bg-muted"
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="grid size-[18px] place-items-center rounded-full border-[1.5px] border-current text-[11px]"
                  >
                    {index + 1}
                  </span>
                  {label}
                  {toFix > 0 ? (
                    <Badge
                      as="span"
                      variant="amber"
                      role="img"
                      aria-label={`${toFix} to fix`}
                    >
                      {toFix}
                    </Badge>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>

      <div>{children}</div>
    </div>
  );
}

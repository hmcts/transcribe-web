"use client";

import { Check, TriangleAlert, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SharedTemplateDialog } from "@/components/admin/templates/shared-template-dialog";
import { StageBadge } from "@/components/admin/templates/stage-badge";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { PageHeading } from "@/components/admin/templates/template-states";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/focus";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
} from "@/components/ui/table";
import { useVersionState } from "@/hooks/use-template-versioning";
import { signedOffText } from "@/lib/sign-off";
import {
  problemCount,
  templateSubLine,
  updatedText,
} from "@/lib/template-list";
import { newTemplateHref, templateHref } from "@/lib/template-routes";
import { listVersionLine } from "@/lib/template-versioning";
import type { AdminTemplate } from "@/lib/templates-api";
import { cn } from "@/lib/utils";

/**
 * The Templates list (DIAAT-563 T-1, T-2, S-6.6; prototype lines 3349 to 3358): the heading
 * and what a template is for, the two ways to add one, and a table of the jurisdiction's
 * templates with their stage, whether set-up is complete, and when each was last changed.
 *
 * No "Used in" column (SD-6): there is no data for it until the hearing record exists.
 * The prototype's "New here?" notice is not built (SD-12).
 *
 * The whole row opens the template for a mouse; the name link is the keyboard and screen
 * reader target, so the row itself is not a tab stop.
 */
export function TemplateList() {
  const { code, jurisdictionName, templates } = useTemplates();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-prose space-y-1">
          <PageHeading>Templates</PageHeading>
          <p className="text-sm text-muted-foreground">
            The Word documents that {code ?? "your jurisdiction"} decisions are
            built from. Judges choose one for each hearing. Its questions become
            the hearing’s Details, and its dictated boxes become the sections in
            Notes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {code ? <SharedTemplateDialog code={code} /> : null}
          <Link href={newTemplateHref()} className={cn(buttonVariants())}>
            <Upload aria-hidden="true" />
            Upload a Word template
          </Link>
        </div>
      </div>
      {templates.length === 0 ? (
        <div
          data-slot="templates-empty"
          className="rounded-md border px-6 py-10 text-center"
        >
          <p className="font-semibold">No templates yet.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Upload a Word template to start.
          </p>
        </div>
      ) : (
        <TemplateTable
          templates={templates}
          jurisdictionName={jurisdictionName}
        />
      )}
    </div>
  );
}

const INTERACTIVE = "a, button, input, select, textarea, label";

function TemplateTable({
  templates,
  jurisdictionName,
}: {
  templates: AdminTemplate[];
  jurisdictionName: string | null;
}) {
  const router = useRouter();
  return (
    <div
      data-slot="templates-table"
      className="overflow-hidden rounded-[var(--bn-r-lg,0.5rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))]"
    >
      <Table>
        <TableCaption className="sr-only">
          {jurisdictionName
            ? `Templates in ${jurisdictionName}`
            : "Templates in this jurisdiction"}
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Template</TableHead>
            <TableHead>Service</TableHead>
            <TableHead>Stage</TableHead>
            <TableHead>Set-up</TableHead>
            <TableHead>Updated</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {templates.map((template) => (
            <TableRow
              key={template.id}
              data-template={template.id}
              className="cursor-pointer"
              onClick={(event) => {
                // A click on the link or anything else that acts on its own is its own.
                if ((event.target as Element).closest(INTERACTIVE)) return;
                router.push(templateHref(template.id));
              }}
            >
              <TableRowHeader className="align-top">
                <Link
                  href={templateHref(template.id)}
                  className={cn(
                    "inline-flex min-h-6 items-center rounded-sm font-semibold text-foreground underline-offset-4 hover:underline",
                    FOCUS_RING
                  )}
                >
                  {template.name}
                </Link>
                <div className="break-all text-xs font-normal text-muted-foreground">
                  {templateSubLine(template)}
                </div>
              </TableRowHeader>
              <TableCell className="align-top text-[13px]">
                {template.service || "—"}
              </TableCell>
              <TableCell className="align-top">
                <StageCell template={template} />
              </TableCell>
              <TableCell className="align-top">
                <SetUpBadge count={problemCount(template)} />
              </TableCell>
              <TableCell className="align-top text-[13px] text-muted-foreground">
                {updatedText(template.updated_at)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * The stage and what goes with it: the sign-off of a Live template and, under
 * `template_versioning` (unit 25), a second line for a version in progress, `Version {n} in
 * {Draft|Test}`. The badge is the live version's stage, so it still says what judges get.
 */
function StageCell({ template }: { template: AdminTemplate }) {
  const versionState = useVersionState(template);
  return (
    <>
      <StageBadge stage={template.stage} />
      {template.stage === "live" && template.sign_off ? (
        <div className="mt-1 text-xs text-muted-foreground">
          {signedOffText(template.sign_off)}
        </div>
      ) : null}
      {versionState?.kind === "in-progress" ? (
        <div
          data-slot="version-line"
          className="mt-1 text-xs text-muted-foreground"
        >
          {listVersionLine(versionState)}
        </div>
      ) : null}
    </>
  );
}

/** `Incomplete: {n} to fix` (amber, an alert icon) or `Complete` (green, a check): a word and an icon, never colour alone. */
export function SetUpBadge({ count }: { count: number }) {
  return count > 0 ? (
    <Badge as="span" variant="amber" data-setup="incomplete">
      <TriangleAlert aria-hidden="true" className="size-3" />
      Incomplete: {count} to fix
    </Badge>
  ) : (
    <Badge as="span" variant="green" data-setup="complete">
      <Check aria-hidden="true" className="size-3" />
      Complete
    </Badge>
  );
}

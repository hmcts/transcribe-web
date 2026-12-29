"use client";

import { useRouter } from "next/navigation";
import type React from "react";
import { TemplateFrame } from "@/components/admin/templates/template-frame";
import { TemplateNotFound } from "@/components/admin/templates/template-not-found";
import {
  discardQuestion,
  useTemplates,
} from "@/components/admin/templates/template-provider";
import { TemplatesAvailable } from "@/components/admin/templates/template-states";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { templateHref } from "@/lib/template-routes";
import type { AdminTemplate } from "@/lib/templates-api";

/**
 * Everything a template's three pages share (the layout of `[templateId]`): the states of the
 * area, the "Template not found" page for an id this jurisdiction does not have, and, for one
 * it does, the guards and the frame.
 */
export function TemplateRoute({ children }: { children: React.ReactNode }) {
  const { current, jurisdictionName } = useTemplates();
  return (
    <TemplatesAvailable>
      {current ? (
        <OpenTemplate template={current}>{children}</OpenTemplate>
      ) : (
        <TemplateNotFound jurisdictionName={jurisdictionName} />
      )}
    </TemplatesAvailable>
  );
}

/**
 * The guards, mounted once for the three steps (they are in the layout, so a step change does
 * not drop and re-add them). Unsaved edits or a change in flight stop a jurisdiction switch
 * and warn before the tab closes or Back is used; a link out of the template's own pages asks
 * `Discard your unsaved changes to {name}?` (the live text). A link to one of this template's
 * own steps never asks: the edits survive it.
 */
function OpenTemplate({
  template,
  children,
}: {
  template: AdminTemplate;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { unsaved, busy } = useTemplates();
  useJurisdictionSwitchGuard({ busy, unsaved });
  const ownSteps = templateHref(template.id, "fields").replace(
    /\/fields$/,
    "/"
  );
  useLeaveGuard(
    unsaved || busy,
    `Leave this page? Your unsaved changes to ${template.name} will be lost.`,
    {
      beforeUnload: true,
      allow: (to) => to.pathname.startsWith(ownSteps),
      // A link in the app: ask in the live words, then follow it. Only while nothing is in
      // flight does the question speak of edits; a change under way is named as such.
      ask: (href) => {
        const question = unsaved
          ? discardQuestion(template.name)
          : `Leave this page? ${template.name} is still being saved.`;
        if (window.confirm(question)) router.push(href);
      },
    }
  );
  return <TemplateFrame template={template}>{children}</TemplateFrame>;
}

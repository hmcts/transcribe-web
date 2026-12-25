"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { TemplatesEditor } from "@/components/admin/templates-editor";
import { useTemplatesRedesign } from "@/hooks/use-templates-redesign";
import { templatesHref } from "@/lib/template-routes";

/**
 * Where the old Templates editor used to be mounted (DIAAT-563, D18, SD-2): the Templates tab of
 * `/admin`, and the `/manage/templates` page of the Manage area.
 *
 * `templates_redesign` on: go to the Templates pages (`templatesHref()`), replacing this address
 * so Back does not return to a tab that only sends the person on. Off, and also when the flags
 * cannot be read: the live editor, exactly as it was (same component, same props, same key).
 *
 * The flags are `null` until the API answers. Until then this shows the loading line the
 * tab already used (`role="status"`), so someone with the flag on never sees the live editor
 * for a moment and then a redirect.
 */
export function TemplatesRedirect({
  code,
  jurisdictionName,
}: {
  code: string;
  /** As people know it: the live editor names it before a template is deleted. */
  jurisdictionName?: string;
}) {
  const { enabled, loaded } = useTemplatesRedesign();
  if (!loaded) return <TemplatesLoading />;
  if (enabled) return <GoToTemplates />;
  return (
    <TemplatesEditor
      key={`templates:${code}`}
      code={code}
      jurisdictionName={jurisdictionName}
    />
  );
}

function TemplatesLoading() {
  return (
    <p role="status" className="text-sm text-muted-foreground">
      Loading templates
    </p>
  );
}

function GoToTemplates() {
  const router = useRouter();
  const sent = useRef(false);
  useEffect(() => {
    // Once, however often this renders (React's strict-mode second effect included).
    if (sent.current) return;
    sent.current = true;
    router.replace(templatesHref());
  }, [router]);
  return <TemplatesLoading />;
}

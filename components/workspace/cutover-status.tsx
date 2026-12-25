"use client";

import { useStatusAfterMount } from "@/hooks/use-status-after-mount";

/**
 * What an old page shows from the moment it has sent the visitor to the workspace until the
 * workspace is there (DIAAT-556, D18). It replaces the old page so that nothing on it can be
 * started (a recording begun now would be unmounted by the navigation). The status is on the page
 * empty and given its words after mount (WCAG 4.1.3).
 */
export function CutoverStatus({ label }: { label: string }) {
  const said = useStatusAfterMount(label);
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <p role="status" className="text-muted-foreground">
        {said}
      </p>
    </div>
  );
}

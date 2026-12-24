"use client";

import { usePageTitle } from "@/hooks/use-page-title";

/**
 * `usePageTitle` as an element, for a place where a hook cannot be called (a page whose
 * component returns early, or one that is a server component with a client child):
 * `<PageTitle title="Transcript" />`. Renders nothing.
 */
export function PageTitle({
  title,
  error = false,
}: {
  title: string;
  error?: boolean;
}): null {
  usePageTitle(title, { error });
  return null;
}

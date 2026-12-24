"use client";

import { useEffect } from "react";
import { pageTitle } from "@/lib/product";

/**
 * Sets the tab title of a client page (WCAG 2.4.2). Server pages export `metadata` instead;
 * the root layout's template gives the same "<page> – BenchNotes".
 *
 * `error` puts "Error: " in front while the page shows an error summary, so a screen reader
 * user who has moved on to another window hears that the page has a problem (AC-X7).
 *
 * The title this replaced is put back when the page is left, unless something else has
 * changed it since: Next.js only rewrites its own `<title>` when the next page's differs from
 * the last one it drew, so a title left behind here would stay. Only `page` and `error`
 * re-run the effect, so a title that another effect sets on purpose and restores (the NOT
 * RECORDING alarm on /record) is not overwritten.
 */
export function usePageTitle(
  page: string,
  { error = false }: { error?: boolean } = {}
): void {
  useEffect(() => {
    const before = document.title;
    const title = pageTitle(page, error);
    document.title = title;
    return () => {
      if (document.title === title) document.title = before;
    };
  }, [page, error]);
}

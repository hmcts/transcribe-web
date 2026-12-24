"use client";

import { useEffect } from "react";
import { pageTitle } from "@/lib/product";

const normalise = (value: string) => value.replace(/[\t\n\f\r ]+/g, " ").trim();

/**
 * The tab title of a Templates page (AC-X9): `"<page> – BenchNotes"`. Like `usePageTitle`, but
 * for pages whose title is only known in the browser (a template's name), which `metadata`
 * cannot give. Next draws its own `<title>` again on every client navigation and on load, and
 * `document.title` is the first `<title>`, so a title set once is lost (seen in a browser, as in
 * the hearing workspace's `useWorkspaceTitle`): it is put back while the page is open, and the
 * title that was there is put back when the page is left, if nobody else changed it since.
 * `error` puts "Error: " in front while the page shows an error summary (AC-X7).
 */
export function useTemplateTitle(page: string, error = false): void {
  useEffect(() => {
    const before = document.title;
    const title = pageTitle(page, error);
    document.title = title;
    const keep = new MutationObserver(() => {
      if (normalise(document.title) !== normalise(title)) {
        document.title = title;
      }
    });
    keep.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => {
      keep.disconnect();
      if (normalise(document.title) === normalise(title)) {
        document.title = before;
      }
    };
  }, [page, error]);
}

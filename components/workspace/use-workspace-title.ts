"use client";

import { useEffect } from "react";
import { useWorkspaceExtras } from "@/components/workspace/extras-context";
import { pageTitle } from "@/lib/product";

/** The tab title while a dictation is not being recorded (DIAAT-297; the live words, SD-5). */
export const NOT_RECORDING_TITLE = "⚠ NOT RECORDING — check now";

/**
 * `document.title` reads back with ASCII whitespace collapsed and trimmed, so a title written
 * with a run of spaces (a part may have one) never reads back as written. Compare
 * both sides this way, or the check below would write, see a change, and write again for ever.
 */
const normalise = (value: string): string =>
  value.replace(/[\t\n\f\r ]+/g, " ").trim();

/**
 * The one owner of `document.title` for the workspace (SD-22). The page is loaded in the
 * browser, so `generateMetadata` cannot know the hearing. `parts` is joined as
 * "<Hearing> – <Tab>", then " – BenchNotes". Callers pass generic words, never the case
 * reference: it can name the parties, and the title reaches history, bookmarks and shared screens. While the extras say `alarm`, the title is the
 * not-recording alarm instead, whatever the tab: nothing else may write the title, or one
 * would lose what the other stored. The title that was there is put back when the workspace
 * is left; while it is open, a title that Next draws over it is replaced again. Inside the workspace the screens that are not a tab (loading failed, not
 * found, switched off) set their title through this hook too: a second writer would fight it.
 */
export function useWorkspaceTitle(parts: readonly string[]): void {
  const { alarm, errorTitle } = useWorkspaceExtras();
  const title = alarm
    ? NOT_RECORDING_TITLE
    : pageTitle(parts.join(" \u2013 "), errorTitle === true);
  useEffect(() => {
    const before = document.title;
    document.title = title;
    // Next draws its own `<title>` again at the head of the page on every client navigation,
    // a tab change included, and `document.title` is the first `<title>`: so what was set
    // is lost (seen in a browser). Put it back while this workspace is open.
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
  }, [title]);
}

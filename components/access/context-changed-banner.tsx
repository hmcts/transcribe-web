"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

/**
 * Another tab changed the context (or a role was removed) since this tab
 * loaded, so the API refused one of its calls with 409 `context_changed`
 * (DIAAT-373). This tab's page state belongs to the old context and must not
 * save into the new one: it asks to reload rather than reloading by itself,
 * which could throw away what the user is typing or dictating.
 */
export function ContextChangedBanner() {
  // The tab keeps its old context until the document really reloads: the recorder's
  // "leave this page?" prompt can be cancelled, and a tab that has dropped its context
  // headers would then save into whatever context the other tab chose. The reloaded
  // page adopts the session's context (AccessProvider.load clears it on startup).
  const reload = () => window.location.reload();
  return (
    <div
      role="alert"
      // Above the /record footer (Record/Pause, Copy, Submit), whose height is `--dock-h`; 0 on
      // every other page, so the bar still sits at the bottom edge there.
      style={{ bottom: "var(--dock-h, 0px)" }}
      className="fixed inset-x-0 z-[100] border-t border-border bg-background p-4 shadow-lg"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Where or as what you work was changed in another tab, so this tab is
          out of date and its changes are not being saved. Reload to continue in
          the new one.
        </p>
        <Button onClick={reload}>Reload this tab</Button>
      </div>
    </div>
  );
}

/**
 * The same state under `redesign_shell` (DIAAT-565a, P:4776): an amber `Notice` in the status
 * banner stack (`components/states/status-banners.tsx`) rather than a bar of its own.
 *
 * The role stays `alert`, as the live bar's is: "its changes are not being saved" is a save
 * problem (D24), which a polite status would let a screen reader miss. The prototype's
 * "Your work here is saved" is not used: it is untrue, the API refuses this tab's writes.
 * Persistent; the tab does not reload by itself, for the reason in `ContextChangedBanner`.
 *
 * TODO(design review): reworded from the live sentence; the design owner and the accessibility
 * lead confirm the copy (shell spec Section 5, item 9).
 */
export function ContextChangedNotice() {
  const reload = () => window.location.reload();
  return (
    <Notice
      variant="amber"
      role="alert"
      data-testid="context-changed-banner"
      actions={
        <Button size="sm" onClick={reload}>
          Reload this tab
        </Button>
      }
    >
      You changed jurisdiction or role in another tab. This tab is out of date
      and its changes are not being saved. Reload this tab to carry on there.
    </Notice>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { HistoryContent } from "@/components/workspace/history-drawer";
import { AboutRecordingContent } from "@/components/workspace/transcript/about-recording-drawer";
import { useStartTranscriptExport } from "@/components/workspace/transcript/export-transcript";
import {
  useWorkspace,
  type WorkspaceDrawer,
} from "@/components/workspace/workspace-context";

const HEADER_MENU = '[data-slot="hearing-menu-trigger"]';

/**
 * The workspace's two drawers (DIAAT-557 About this recording, DIAAT-556 History; workspace-8),
 * in one kit `Sheet` so that moving from one to the other (the About drawer's History button)
 * does not close and reopen the panel. The kit's sheet gives the focus trap, Escape and the
 * overlay; this host gives where focus goes.
 *
 * Focus: on opening it goes to the drawer's title (a heading, so a screen reader hears the drawer's
 * name first and a keyboard user is at the top), and when the drawer closes it goes back to what
 * had it when the drawer was opened. A menu item has already closed its menu by then, which leaves
 * focus on nothing, so the header's actions button stands in for it. A jump closes the drawer and
 * then moves the player, and focus returns without scrolling the page away from the passage the
 * jump scrolled to.
 */
export function WorkspaceDrawers() {
  const workspace = useWorkspace();
  const exportTranscript = useStartTranscriptExport();
  const drawer = workspace?.drawer ?? null;
  // The drawer last shown, so that its content stays while the sheet slides out.
  const last = useRef<WorkspaceDrawer>("about");
  if (drawer) last.current = drawer;
  const content = useRef<HTMLDivElement>(null);
  const jumped = useRef(false);

  // Moving from one drawer to the other replaces the content under focus: go to the new title.
  useEffect(() => {
    if (!drawer) return;
    content.current
      ?.querySelector<HTMLElement>("[data-drawer-title]")
      ?.focus({ preventScroll: true });
  }, [drawer]);

  // A hearing entity with no recording has the History drawer only (D41), and no About.
  if (!(workspace?.hearing || workspace?.record)) return null;
  const { openHistory, closeDrawer, drawerOpener, takeAfterClose } = workspace;
  const shown = workspace.hearing ? (drawer ?? last.current) : "history";

  const jump = (run: () => void) => {
    jumped.current = true;
    closeDrawer(run);
  };

  return (
    <Sheet
      open={drawer !== null}
      onOpenChange={(open) => {
        if (!open) closeDrawer();
      }}
    >
      <SheetContent
        ref={content}
        side="right"
        // The title is the description enough; Radix asks to be told so.
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          content.current
            ?.querySelector<HTMLElement>("[data-drawer-title]")
            ?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          // Focus is given back by hand: to where the drawer was opened from, else the header's
          // actions button.
          event.preventDefault();
          const opener = drawerOpener.current;
          const target =
            opener?.isConnected && opener !== document.body
              ? opener
              : document.querySelector<HTMLElement>(HEADER_MENU);
          target?.focus({ preventScroll: jumped.current });
          jumped.current = false;
          takeAfterClose()?.();
        }}
      >
        {shown === "about" ? (
          <AboutRecordingContent
            onOpenHistory={() => openHistory?.()}
            onExport={() => {
              if (exportTranscript) closeDrawer(exportTranscript);
            }}
            onJump={jump}
          />
        ) : (
          <HistoryContent onJump={jump} />
        )}
      </SheetContent>
    </Sheet>
  );
}

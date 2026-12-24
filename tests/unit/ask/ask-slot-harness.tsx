import type React from "react";
import { AskProvider } from "@/components/workspace/ask/ask-provider";
import { AskSlot } from "@/components/workspace/ask-slot";
import { PlayMomentProvider } from "@/components/workspace/transcript/play-moment";
import type { WorkspaceTab } from "@/lib/workspace/tabs";
import { page } from "./ask-flags";

/** A hearing's page as the shell draws it, around the slot. */
export function Page({
  hearingId = "h1",
  tab = "transcript",
  children,
}: {
  hearingId?: string | null;
  tab?: WorkspaceTab;
  children?: React.ReactNode;
}) {
  // The workspace holds the hearing in the address.
  page.hearingId = hearingId ?? "h1";
  return (
    <AskProvider hearingId={hearingId}>
      <PlayMomentProvider>
        <button type="button">site header</button>
        <div data-slot="hearing-workspace">
          <div data-slot="workspace-main">
            <button type="button">page button</button>
          </div>
          <AskSlot tab={tab} />
        </div>
        <footer data-slot="app-footer">
          <a href="/help">Help</a>
        </footer>
        {children}
      </PlayMomentProvider>
    </AskProvider>
  );
}

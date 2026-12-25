"use client";

import type React from "react";
import {
  AskPanelContents,
  useAskPanelClass,
} from "@/components/workspace/ask/ask-panel";
import { AskPill } from "@/components/workspace/ask/ask-pill";
import { useAsk } from "@/components/workspace/ask/ask-provider";
import {
  useAskLayout,
  useAskWidth,
} from "@/components/workspace/ask/use-ask-layout";
import { useAskShortcut } from "@/components/workspace/ask/use-ask-shortcut";
import { useSheetInert } from "@/components/workspace/ask/use-sheet-inert";
import type { WorkspaceTab } from "@/lib/workspace/tabs";

/**
 * The named place for Ask about this hearing, beside the workspace (prototype lines 725-727 and
 * 956-958).
 *
 * Ask is behind its own `hearing_assistant` flag, and needs `hearing_workspace` and a hearing with a
 * recording. Without them this renders an empty, hidden region, and nothing else is added to the
 * page. No keyboard handler, no `--ask-w`, no `inert`.
 *
 * With Ask on it mounts the panel, or the bar when the panel is minimised, and the behaviour that
 * goes with them (`AskMounted`). The slot is the one landmark: while the panel is shown the
 * `aside` is the panel itself (`#ask-panel`, labelled by its heading), so there is never a second
 * one inside it (BD-ask-3-4).
 *
 * Layout mapping, prototype to the live workspace (BD-ask-4-1): `.hws.has-ask` is
 * `[data-slot="hearing-workspace"].has-ask`; `.hws-main` is `[data-slot="workspace-main"]`; the
 * footer is `[data-slot="app-footer"]`; `.ws-grid` is `[data-ask-grid]` with its `.rail` as
 * `[data-ask-rail]`; the page's `padding-right: var(--ask-w)` is the workspace grid's second column.
 */
export function AskSlot({
  tab,
  children,
}: {
  tab: WorkspaceTab;
  children?: React.ReactNode;
}) {
  const { mounted } = useAskLayout();
  if (mounted && !children) return <AskMounted tab={tab} />;
  return (
    <aside
      aria-label="Ask about this hearing"
      hidden={!children}
      data-slot="ask-slot"
      className="min-w-0"
    >
      {children}
    </aside>
  );
}

function AskMounted({ tab }: { tab: WorkspaceTab }) {
  const { minimised } = useAsk();
  const { docked, sheet } = useAskLayout();
  const panelClass = useAskPanelClass();
  useAskShortcut();
  useAskWidth(docked);
  useSheetInert(sheet);
  // Minimised, it is the same component drawing nothing, not an unmount: it still has to take the
  // answer to a question asked before.
  return (
    <>
      <aside
        id={minimised ? undefined : "ask-panel"}
        aria-labelledby="ask-h"
        data-slot="ask-slot"
        data-mode={sheet ? "sheet" : "docked"}
        className={panelClass}
        hidden={minimised}
      >
        <AskPanelContents tab={tab} />
      </aside>
      <AskPill />
    </>
  );
}

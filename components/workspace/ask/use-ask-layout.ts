"use client";

import { useEffect } from "react";
import { useAskPlace } from "@/components/workspace/ask/ask-provider";
import { useWorkspace } from "@/components/workspace/workspace-context";
import {
  useHearingAssistant,
  useHearingWorkspace,
} from "@/providers/runtime-flags";

/** The width the docked panel takes (P:725-727). It is also the width in `app/globals.css`. */
export const ASK_WIDTH = "380px";
export const ASK_WIDTH_VAR = "--ask-w";

export interface AskLayout {
  /**
   * Ask is on the page: `hearing_assistant` and `hearing_workspace` are on, and the hearing in view
   * has a recording to ask about.
   */
  mounted: boolean;
  /** The panel is a column beside the hearing (wide, not minimised). */
  docked: boolean;
  /** The panel is a sheet over the hearing (narrow, opened). */
  sheet: boolean;
}

/**
 * Whether Ask is on the page, and in which shape. The one place that decides it, so the slot, the
 * workspace's `has-ask` class and the shortcut can never disagree:
 * the flag, the workspace flag and a hearing in view (the provider holds a hearing id only under a
 * hearing's route) that has a recording: a hearing of notes alone has nothing to ask about. Reads
 * the flags live, so switching `hearing_assistant` off takes the panel away.
 * Not inside a provider (a test, a page that is not a hearing's) it is off.
 */
export function useAskLayout(): AskLayout {
  const assistant = useHearingAssistant();
  const workspace = useHearingWorkspace();
  const ask = useAskPlace();
  const recorded = (useWorkspace()?.hearing?.days.length ?? 0) > 0;
  const live =
    assistant &&
    workspace &&
    recorded &&
    ask !== null &&
    ask.hearingId !== null;
  const shown = live && !ask.minimised;
  return {
    mounted: live,
    docked: shown && ask.docked,
    sheet: shown && ask.narrow,
  };
}

/**
 * Publishes the docked panel's width as `--ask-w` on `<html>` (the way `--dock-h` is), so the
 * workspace column, the footer and the dictation dock, which are not all inside one element, move
 * by the same amount. It is not set (0 by `:root`) when the panel is minimised, a sheet, or gone,
 * and is removed on unmount, so leaving the hearing or switching the flag off gives the page back.
 */
export function useAskWidth(docked: boolean): void {
  useEffect(() => {
    if (!docked) return;
    const root = document.documentElement;
    root.style.setProperty(ASK_WIDTH_VAR, ASK_WIDTH);
    return () => {
      root.style.removeProperty(ASK_WIDTH_VAR);
    };
  }, [docked]);
}

"use client";

import { createContext, useContext } from "react";
import type { UseAutosave } from "./use-autosave";

// DIAAT-539, AC-X15: the Decision tab's autosave, for what is rendered inside the tab (the toolbar's
// action slots, the rail, a block's extras). Mark as ready, Mark as issued, Make a new version and
// Restore (decision-14, decision-18) call `flush()` before they send their own request and stop when
// it says false: words still waiting for their 2 s must be saved first, or the request would be
// made against a version they are about to make stale.

const AutosaveContext = createContext<UseAutosave | null>(null);

export const AutosaveProvider = AutosaveContext.Provider;

/** The tab's autosave, or null outside a Decision tab. */
export function useDecisionAutosave(): UseAutosave | null {
  return useContext(AutosaveContext);
}

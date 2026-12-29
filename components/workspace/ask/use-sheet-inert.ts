"use client";

import { useEffect } from "react";

/**
 * What the sheet covers: the workspace's main area and the footer (P:5094-5095). The site header
 * stays reachable, as in the prototype; the sheet starts under it.
 */
export const SHEET_COVERED_SELECTOR =
  '[data-slot="workspace-main"], [data-slot="app-footer"]';

/**
 * While the sheet is open the page behind it is `inert`, so focus and a screen reader cannot go
 * under it (AC-X3). Put back when `active` turns false and when the component using it unmounts,
 * which is what happens when the route leaves a hearing and when the flag turns off. An element
 * that was already inert (something else's doing) is left as it was found.
 *
 * Set as the attribute, not the property, so it also works where `inert` is not implemented as a
 * property.
 */
export function useSheetInert(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const ours: Element[] = [];
    for (const element of document.querySelectorAll(SHEET_COVERED_SELECTOR)) {
      if (element.hasAttribute("inert")) continue;
      element.setAttribute("inert", "");
      ours.push(element);
    }
    return () => {
      for (const element of ours) element.removeAttribute("inert");
    };
  }, [active]);
}

import type { screen as testingScreen } from "@testing-library/react";
import { expect } from "vitest";

/**
 * D24: every toast's content must also exist on the page, so nobody depends on a message
 * that times out (or that they did not hear). Every unit that adds a toast calls this with
 * the toast's text once the screen has rendered the state the toast reports.
 *
 *   expectAlsoOnPage(screen, "Saved");
 *
 * The text is looked for anywhere in the document except inside `#toasts`. A string matches
 * as a case-insensitive substring of an element's own text (the toast's text may be one
 * sentence of a longer line on the page); pass a regular expression for anything stricter.
 * Visually hidden text (`sr-only`) counts: it is on the page for a screen reader.
 */
export function expectAlsoOnPage(
  screen: Pick<typeof testingScreen, "queryAllByText">,
  text: string | RegExp
): void {
  const matches = screen
    .queryAllByText(text, { exact: false })
    .filter((element) => !element.closest("#toasts"));
  expect(
    matches.length,
    `D24: the toast text ${String(text)} is not also on the page (outside #toasts)`
  ).toBeGreaterThan(0);
}

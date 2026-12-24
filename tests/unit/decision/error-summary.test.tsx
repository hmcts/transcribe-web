import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { DecisionRail } from "@/components/workspace/decision/decision-rail";
import { DecisionErrorSummary } from "@/components/workspace/decision/error-summary";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  incompleteDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// DIAAT-542, AC-X7, AC-X3 (P:2873): the error summary after Mark as ready with gaps.

const gaps = incompleteDocument().gaps;

describe("DecisionErrorSummary", () => {
  it("is an alert that takes focus, with the heading, the intro and one link per gap", () => {
    render(<DecisionErrorSummary gaps={gaps} hearingId="h-1" />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("id", "err-sum");
    expect(alert).toHaveAttribute("tabindex", "-1");
    expect(alert).toHaveFocus();
    expect(
      within(alert).getByRole("heading", {
        level: 3,
        name: "There's a problem",
      })
    ).toBeInTheDocument();
    expect(alert).toHaveTextContent(
      "Finish these before marking the decision as ready:"
    );
    const links = within(alert).getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Enter appellant name",
      "Date of hearing: Enter the date as day, month and year.",
      "Dictate or type “Reasons”",
    ]);
  });

  it("links questions to their field in Details and dictated sections to Notes", () => {
    render(<DecisionErrorSummary gaps={gaps} hearingId="h-1" />);
    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual([
      "/hearing/h-1/details#f-Appellant",
      "/hearing/h-1/details#f-HearingDate",
      "/hearing/h-1/notes/Reasons",
    ]);
  });

  it("encodes a tag with spaces and slashes so the link still reaches it", () => {
    render(
      <DecisionErrorSummary
        gaps={[
          { tag: "Case no/1 a", label: "Case number", kind: "question" },
          { tag: "Day 1/2", label: "Day one", kind: "dictated" },
        ]}
        hearingId="current"
      />
    );
    const [details, notes] = screen.getAllByRole("link");
    expect(details).toHaveAttribute(
      "href",
      "/hearing/current/details#f-Case-20-no-2f-1-20-a"
    );
    expect(notes).toHaveAttribute("href", "/hearing/current/notes/Day%201%2F2");
    // Nothing in the fragment a browser would rewrite.
    expect(
      new URL(details.getAttribute("href") as string, "http://x").hash
    ).toBe("#f-Case-20-no-2f-1-20-a");
  });

  it("is styled with links at least 24 px high, and scrolled below the sticky header (AC-X3)", () => {
    // jsdom does not lay out: the rules that give the height and the offset are read from the sheet.
    const css = readFileSync(
      path.join(process.cwd(), "app/globals.css"),
      "utf8"
    );
    const link = css.match(/\.decision-error-summary a \{[^}]*\}/)?.[0] ?? "";
    expect(link).toContain("min-height: 24px");
    const summary = css.match(/\.decision-error-summary \{[^}]*\}/)?.[0] ?? "";
    expect(summary).toContain("scroll-margin-top");
    expect(summary).toContain("--chrome-top");
    expect(summary).toContain("--pinned-top");
    expect(summary).toContain("border: 3px solid");
  });

  it("draws nothing with no gaps", () => {
    const { container } = render(
      <DecisionErrorSummary gaps={[]} hearingId="h-1" />
    );
    expect(container.innerHTML).toBe("");
  });

  it("takes focus again when focusKey changes, and not on a rerender with the same key", () => {
    const { rerender } = render(
      <DecisionErrorSummary gaps={gaps} hearingId="h-1" focusKey={1} />
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveFocus();
    (screen.getAllByRole("link")[0] as HTMLElement).focus();
    rerender(<DecisionErrorSummary gaps={gaps} hearingId="h-1" focusKey={1} />);
    expect(alert).not.toHaveFocus();
    rerender(<DecisionErrorSummary gaps={gaps} hearingId="h-1" focusKey={2} />);
    expect(alert).toHaveFocus();
  });

  it("has nothing axe reports", async () => {
    const { container } = render(
      <DecisionErrorSummary gaps={gaps} hearingId="h-1" />
    );
    const violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

describe("DecisionRail", () => {
  it("has the checklist and no summary by default, the summary above it when asked", () => {
    const doc = incompleteDocument();
    const { rerender } = render(
      <DecisionRail document={doc} hearingId="h-1" />
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 2, name: "3 things to finish" })
    ).toBeInTheDocument();
    rerender(<DecisionRail document={doc} hearingId="h-1" showErrorSummary />);
    const rail = document.querySelector(
      "[data-slot=decision-rail]"
    ) as HTMLElement;
    expect(rail.firstElementChild).toBe(screen.getByRole("alert"));
  });

  it("draws no summary when no gap is left, even if asked", () => {
    render(
      <DecisionRail
        document={completeDocument()}
        hearingId="h-1"
        showErrorSummary
      />
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps what other units add as children, after the checklist", () => {
    render(
      <DecisionRail document={completeDocument()} hearingId="h-1">
        <section data-testid="status" />
      </DecisionRail>
    );
    const rail = document.querySelector(
      "[data-slot=decision-rail]"
    ) as HTMLElement;
    // "How this document is made" (`decision-12`) is always the last card; the others' children
    // come after the checklist and before it.
    const status = screen.getByTestId("status");
    expect(rail.lastElementChild).not.toBe(status);
    expect(rail.lastElementChild).toHaveAttribute(
      "data-slot",
      "decision-how-made"
    );
    expect(status.nextElementSibling).toBe(rail.lastElementChild);
    expect(status.previousElementSibling).not.toBeNull();
  });
});

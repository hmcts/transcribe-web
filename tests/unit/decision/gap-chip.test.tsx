import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  push: vi.fn(),
  workspace: null as null | { hearingId: string },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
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

import { DocumentView } from "@/components/workspace/decision/document-view";
import { AddAnswerProvider } from "@/lib/decision/add-answer-context";
import type { DecisionDocument } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

// DIAAT-541 (DA-17, DA-18): the four chips of the text: what is a button, what is a link, what is
// muted and not focusable, and that none sits in a textbox. AC-X6 (names), AC-X1 (axe).

const show = (doc: DecisionDocument) => render(<DocumentView document={doc} />);

beforeEach(() => {
  h.push.mockReset();
  h.workspace = { hearingId: "hearing-1" };
});

describe("a required question with no answer", () => {
  it("is a button that says what is missing, and opens that question in Details by default", async () => {
    const user = userEvent.setup();
    show(incompleteDocument());
    const chip = screen.getByRole("button", {
      name: "[Appellant name] — missing, add it",
    });
    expect(chip.tagName).toBe("BUTTON");
    expect(chip).toHaveAttribute("type", "button");
    // The brackets are the visible text: the same marker as in the Word file.
    expect(chip.firstChild?.textContent).toBe("[Appellant name]");
    expect(within(chip).getByText(/missing, add it/).className).toContain(
      "sr-only"
    );
    await user.click(chip);
    expect(h.push).toHaveBeenCalledWith(
      "/hearing/hearing-1/details#f-Appellant"
    );
  });

  it("is also reached by the keyboard", async () => {
    const user = userEvent.setup();
    show(incompleteDocument());
    screen.getByRole("button", { name: /^\[Appellant name\]/ }).focus();
    await user.keyboard("{Enter}");
    expect(h.push).toHaveBeenCalledTimes(1);
    await user.keyboard(" ");
    expect(h.push).toHaveBeenCalledTimes(2);
  });

  it("uses the live draft's address when the tab is not on a hearing's own page", async () => {
    h.workspace = null;
    const user = userEvent.setup();
    show(incompleteDocument());
    await user.click(
      screen.getByRole("button", { name: /^\[Appellant name\]/ })
    );
    expect(h.push).toHaveBeenCalledWith("/hearing/current/details#f-Appellant");
  });

  it("goes to the dialog of decision-13b once that is provided, not to Details", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    render(
      <AddAnswerProvider value={{ open }}>
        <DocumentView document={incompleteDocument()} />
      </AddAnswerProvider>
    );
    await user.click(
      screen.getByRole("button", { name: /^\[Appellant name\]/ })
    );
    expect(open).toHaveBeenCalledWith("Appellant");
    expect(h.push).not.toHaveBeenCalled();
  });
});

describe("an answer that does not fit", () => {
  it("is the same button with the API's message in its hidden text", async () => {
    const user = userEvent.setup();
    show(incompleteDocument());
    const chip = screen.getByRole("button", {
      name: "[Date of hearing] — Enter the date as day, month and year. Change it.",
    });
    expect(chip.firstChild?.textContent).toBe("[Date of hearing]");
    await user.click(chip);
    expect(h.push).toHaveBeenCalledWith(
      "/hearing/hearing-1/details#f-HearingDate"
    );
  });
});

describe("a dictated box with no words", () => {
  it("is a link, not a button, to that section of Notes", () => {
    show(incompleteDocument());
    const link = screen.getByRole("link", { name: "Dictate “Reasons”" });
    expect(link).toHaveAttribute("href", "/hearing/hearing-1/notes/Reasons");
    expect(link.getAttribute("data-chip")).toBe("dictated");
    expect(screen.queryByRole("button", { name: /Reasons/ })).toBeNull();
  });

  it("encodes a section tag with a slash or a space in the address", () => {
    const doc = incompleteDocument();
    doc.blocks.Reasons = { ...doc.blocks.Reasons, tag: "Day 1/2" };
    doc.blocks["Day 1/2"] = doc.blocks.Reasons;
    doc.layout = doc.layout.map((node) =>
      node.runs.some((run) => "box" in run && run.box === "Reasons")
        ? { ...node, runs: [{ box: "Day 1/2" }] }
        : node
    );
    show(doc);
    expect(
      screen.getByRole("link", { name: "Dictate “Reasons”" })
    ).toHaveAttribute("href", "/hearing/hearing-1/notes/Day%201%2F2");
  });
});

describe("what is muted and not focusable", () => {
  it("is an optional question with no answer: text, no button, no link", () => {
    show(completeDocument());
    const chip = document.querySelector(".decision-chip") as HTMLElement;
    expect(chip).toHaveTextContent("Costs");
    expect(chip.tagName).toBe("SPAN");
    expect(chip.tabIndex).toBe(-1);
    expect(chip).toHaveTextContent("optional, not answered");
    expect(screen.queryByRole("button", { name: /Costs/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Costs/ })).toBeNull();
  });

  it("is a BenchNotes box with nothing to print: what it waits for, not focusable", () => {
    const doc = completeDocument();
    doc.blocks.LegalIssues = {
      ...doc.blocks.LegalIssues,
      state: "empty_optional",
      paragraphs: [],
    };
    show(doc);
    const chip = document.querySelector(
      '[data-tag="LegalIssues"] .decision-chip'
    ) as HTMLElement;
    expect(chip).toHaveTextContent(
      "Legal issues: filled when “Legal issues chosen” is answered"
    );
    expect(chip).toHaveTextContent("nothing to print yet");
    expect(chip.closest("button, a")).toBeNull();
  });
});

describe("placement and what is left alone", () => {
  it("is never inside a role=textbox (DA-18) and is not a block's own text", () => {
    show(incompleteDocument());
    for (const textbox of document.querySelectorAll("[role=textbox]")) {
      expect(textbox.querySelector("button, a")).toBeNull();
    }
    for (const chip of document.querySelectorAll(".decision-slot")) {
      expect(chip.closest("[role=textbox]")).toBeNull();
    }
    expect(document.querySelectorAll(".decision-slot")).toHaveLength(3);
  });

  it("puts the three gaps in the tab order, in the template's order, and nothing else is a stop but a textbox", async () => {
    const user = userEvent.setup();
    show(incompleteDocument());
    const stops: Element[] = [];
    for (let at = 0; at < 20; at += 1) {
      await user.tab();
      const active = document.activeElement;
      if (!active || active === document.body) break;
      stops.push(active);
    }
    // The boxes the judge can type into (`decision-16`) are stops of their own; nothing else is.
    for (const stop of stops) {
      expect(
        stop.classList.contains("decision-slot") ||
          stop.getAttribute("role") === "textbox"
      ).toBe(true);
    }
    const chips = stops.filter((stop) =>
      stop.classList.contains("decision-slot")
    );
    expect(chips).toHaveLength(3);
    expect(chips[0]).toHaveTextContent("[Appellant name]");
    expect(chips[1]).toHaveTextContent("[Date of hearing]");
    expect(chips[2]).toHaveTextContent("Dictate “Reasons”");
  });

  it("prints the marker as text and offers nothing once the decision is issued", () => {
    const doc = { ...incompleteDocument(), state: "issued" as const };
    show(doc);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("[Appellant name]")).toBeInTheDocument();
    // And an issued decision from the API has no gaps to begin with.
    show(issuedDocument());
    expect(document.querySelectorAll(".decision-slot")).toHaveLength(0);
  });

  it("prints the marker as text for an older version that is not the current one", () => {
    const doc = {
      ...incompleteDocument(),
      view: { version: 2, current: false },
    };
    show(doc);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the whole-box chip in place of its marker, so the text is not said twice", () => {
    show(incompleteDocument());
    const block = document.querySelector('[data-tag="Reasons"]') as HTMLElement;
    expect(block).toHaveTextContent("Dictate “Reasons”");
    expect(block.textContent).not.toContain("nothing dictated yet");
  });
});

describe("axe", () => {
  it("has nothing to report on a page with every kind of chip", async () => {
    const doc = incompleteDocument();
    doc.blocks.Costs = {
      ...doc.blocks.Costs,
      state: "empty_optional",
      paragraphs: [],
    };
    const { container } = show(doc);
    const violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

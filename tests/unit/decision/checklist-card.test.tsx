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

import { ChecklistCard } from "@/components/workspace/decision/checklist-card";
import { AddAnswerProvider } from "@/lib/decision/add-answer-context";
import type { DecisionDocument } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

// DIAAT-542 AC 4.1.1 (checklist with progress), DIAAT-541 (Add opens just that question), AC-X6, AC-X7.

const card = (doc: DecisionDocument) =>
  render(<ChecklistCard document={doc} hearingId="hearing-1" />);

beforeEach(() => {
  h.push.mockReset();
  h.workspace = { hearingId: "hearing-1" };
});

describe("the heading", () => {
  it("counts what is left, in the plural", () => {
    card(incompleteDocument());
    expect(
      screen.getByRole("heading", { level: 2, name: "3 things to finish" })
    ).toBeInTheDocument();
  });

  it("is singular for one", () => {
    const doc = incompleteDocument();
    doc.gaps = doc.gaps.slice(0, 1);
    card(doc);
    expect(
      screen.getByRole("heading", { level: 2, name: "1 thing to finish" })
    ).toBeInTheDocument();
  });

  it("is Ready to issue when nothing is left, and Issued when issued", () => {
    const view = card(completeDocument());
    expect(
      screen.getByRole("heading", { name: "Ready to issue" })
    ).toBeInTheDocument();
    view.unmount();
    card(issuedDocument());
    expect(screen.getByRole("heading", { name: "Issued" })).toBeInTheDocument();
  });

  it("names the card by its heading", () => {
    card(incompleteDocument());
    expect(
      screen.getByRole("region", { name: "3 things to finish" })
    ).toBeInTheDocument();
  });
});

describe("the progress bar", () => {
  it("has a name, a range, a value and words, and shows the words", () => {
    card(incompleteDocument());
    const bar = screen.getByRole("progressbar", {
      name: "Decision completeness",
    });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("aria-valuenow", "60");
    expect(bar).toHaveAttribute("aria-valuetext", "3 of 5 done");
    expect(screen.getByText("3 of 5 done")).toBeInTheDocument();
    expect((bar.firstElementChild as HTMLElement).style.width).toBe("60%");
    expect(bar).toHaveAttribute("data-pending", "true");
  });

  it("is in the success state with all done", () => {
    card(completeDocument());
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "100");
    expect(bar).toHaveAttribute("data-pending", "false");
    expect(screen.getByText("5 of 5 done")).toBeInTheDocument();
  });

  it("is not drawn when there is nothing to count: the card says only its heading", () => {
    const doc = completeDocument();
    doc.progress = { done: 0, total: 0 };
    doc.benchnotes_filled = [];
    doc.gaps = [];
    card(doc);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Ready to issue" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/done/)).toBeNull();
  });
});

describe("the rows", () => {
  it("has a list, with an icon (hidden from assistive technology) and a sub line on every row", () => {
    card(incompleteDocument());
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    for (const item of items) {
      const icon = item.querySelector("svg");
      expect(icon).not.toBeNull();
      expect(icon).toHaveAttribute("aria-hidden", "true");
    }
    expect(items[0]).toHaveTextContent("Appellant name");
    expect(items[0]).toHaveTextContent("Question in Details");
    expect(items[1]).toHaveTextContent("Date of hearing");
    expect(items[1]).toHaveTextContent(
      "Enter the date as day, month and year."
    );
    expect(items[2]).toHaveTextContent("Dictated section is empty");
    expect(items[3]).toHaveTextContent(
      "BenchNotes filled 1 box (legal issues)"
    );
  });

  it("gives a question 'Add <label>', a wrong answer 'Change <label>' and a dictated section a 'Dictate <label>' link", () => {
    card(incompleteDocument());
    expect(
      screen.getByRole("button", { name: "Add Appellant name" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Change Date of hearing" })
    ).toBeInTheDocument();
    const dictate = screen.getByRole("link", { name: "Dictate Reasons" });
    expect(dictate).toHaveAttribute("href", "/hearing/hearing-1/notes/Reasons");
    // The visible text is the short word; the label is in hidden text.
    expect(dictate.firstChild?.textContent).toBe("Dictate");
  });

  it("opens just that question when Add or Change is used, in Details by default", async () => {
    const user = userEvent.setup();
    card(incompleteDocument());
    await user.click(
      screen.getByRole("button", { name: "Add Appellant name" })
    );
    expect(h.push).toHaveBeenLastCalledWith(
      "/hearing/hearing-1/details#f-Appellant"
    );
    await user.click(
      screen.getByRole("button", { name: "Change Date of hearing" })
    );
    expect(h.push).toHaveBeenLastCalledWith(
      "/hearing/hearing-1/details#f-HearingDate"
    );
  });

  it("hands the tag to the dialog when decision-13b provides one", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    render(
      <AddAnswerProvider value={{ open }}>
        <ChecklistCard document={incompleteDocument()} hearingId="hearing-1" />
      </AddAnswerProvider>
    );
    await user.click(
      screen.getByRole("button", { name: "Add Appellant name" })
    );
    expect(open).toHaveBeenCalledWith("Appellant");
    expect(h.push).not.toHaveBeenCalled();
  });

  it("shows the ok rows with the questions answered, only while no question is left", () => {
    const view = card(completeDocument());
    expect(
      screen.getByText("All the questions in Details are answered")
    ).toBeInTheDocument();
    expect(
      screen.getByText("BenchNotes filled 2 boxes (legal issues, summary)")
    ).toBeInTheDocument();
    view.unmount();
    card(incompleteDocument());
    expect(
      screen.queryByText("All the questions in Details are answered")
    ).toBeNull();
  });

  it("leaves the BenchNotes row out when it filled nothing", () => {
    const doc = completeDocument();
    doc.benchnotes_filled = [];
    card(doc);
    expect(screen.queryByText(/BenchNotes filled/)).toBeNull();
  });

  it("offers nothing to change once issued", () => {
    card({ ...incompleteDocument(), state: "issued" });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Question in Details")).toBeInTheDocument();
  });

  it("has no two buttons with the same name, whatever the gaps", () => {
    card(incompleteDocument());
    const names = screen
      .getAllByRole("button")
      .map((button) => button.textContent?.trim());
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("axe", () => {
  it("has nothing to report with gaps, or without", async () => {
    for (const doc of [incompleteDocument(), completeDocument()]) {
      const { container, unmount } = card(doc);
      const violations = await scanWithAxe(container);
      expect(violations, describeViolations(violations)).toEqual([]);
      unmount();
    }
  });
});

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DocumentView } from "@/components/workspace/decision/document-view";
import {
  UNSUPPORTED_PART_MESSAGE,
  UNSUPPORTED_PART_TEXT,
} from "@/lib/decision/display";
import type { DecisionDocument, LayoutNode } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  incompleteDocument,
  issuedDocument,
  twoDayDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// DIAAT-539 AC 1.1.1 (the document looks like the Word layout), DA-2 (drawn from the model), DA-17,
// DA-18 (no block is a textbox that holds buttons), AC-X1.

const text = (value: string): LayoutNode["runs"][number] => ({ text: value });

function view(doc: DecisionDocument) {
  return render(<DocumentView document={doc} />);
}

const only = (layout: LayoutNode[]): DecisionDocument => ({
  ...completeDocument(),
  layout,
});

const tagged = (tag: string) =>
  document.querySelector(`[data-tag="${tag}"]`) as HTMLElement;

describe("DocumentView", () => {
  it("is one article named for the template, holding the layout in order", () => {
    view(completeDocument());
    const article = screen.getByRole("article", {
      name: "Decision and reasons document",
    });
    const shown = within(article)
      .getAllByRole("heading")
      .map((h) => h.textContent);
    expect(shown).toEqual([
      "Decision and reasons",
      "Legal issues",
      "Evidence",
      "Reasons",
      "Summary",
    ]);
    const all = article.textContent ?? "";
    expect(all).toContain("Appeal reference: PA/00123/2026");
    // Order: the evidence comes before the reasons, as in the template.
    expect(all.indexOf("The appellant gave oral")).toBeGreaterThan(-1);
    expect(all.indexOf("The appellant gave oral")).toBeLessThan(
      all.indexOf("I accept the appellant")
    );
  });

  it("draws every heading as an h3, whatever its level in Word", () => {
    view(
      only([
        { id: "n0", kind: "heading", level: 1, runs: [text("One")] },
        { id: "n1", kind: "heading", level: 4, runs: [text("Four")] },
      ])
    );
    expect(screen.getAllByRole("heading").map((h) => h.tagName)).toEqual([
      "H3",
      "H3",
    ]);
  });

  it("turns align into text-align and leaves 'left' to the default", () => {
    view(
      only([
        { id: "n0", kind: "paragraph", align: "center", runs: [text("Mid")] },
        { id: "n1", kind: "paragraph", align: "right", runs: [text("Right")] },
        { id: "n2", kind: "paragraph", align: "justify", runs: [text("Just")] },
        { id: "n3", kind: "paragraph", align: "left", runs: [text("Left")] },
        { id: "n4", kind: "heading", align: "center", runs: [text("Head")] },
      ])
    );
    expect(screen.getByText("Mid").style.textAlign).toBe("center");
    expect(screen.getByText("Right").style.textAlign).toBe("right");
    expect(screen.getByText("Just").style.textAlign).toBe("justify");
    expect(screen.getByText("Left").style.textAlign).toBe("");
    expect(screen.getByRole("heading", { name: "Head" }).style.textAlign).toBe(
      "center"
    );
  });

  it("keeps bold, italic and underline of the template's own runs", () => {
    view(
      only([
        {
          id: "n0",
          kind: "paragraph",
          runs: [
            { text: "B", bold: true },
            { text: "I", italic: true },
            { text: "U", underline: true },
            { text: "BIU", bold: true, italic: true, underline: true },
          ],
        },
      ])
    );
    expect(screen.getByText("B").tagName).toBe("STRONG");
    expect(screen.getByText("I").tagName).toBe("EM");
    expect(screen.getByText("U").tagName).toBe("U");
    const all = screen.getByText("BIU");
    expect(all.tagName).toBe("U");
    expect(all.closest("em")).not.toBeNull();
    expect(all.closest("strong")).not.toBeNull();
  });

  it("indents a list item by its level and does not number it", () => {
    view(
      only([
        {
          id: "n0",
          kind: "paragraph",
          list: { level: 1 },
          runs: [text("Item")],
        },
      ])
    );
    expect(screen.getByText("Item").style.marginLeft).toBe("3rem");
  });

  it("draws the DRAFT line as a centred, bold note", () => {
    view(incompleteDocument());
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("DRAFT – incomplete");
    expect(note.tagName).toBe("P");
    expect(note.classList.contains("decision-notice")).toBe(true);
  });

  it("shows an unsupported part as a muted '(image)' with the sentence as its title and as text", () => {
    view(
      only([
        { id: "n0", kind: "unsupported", runs: [text(UNSUPPORTED_PART_TEXT)] },
      ])
    );
    const mark = screen.getByText(UNSUPPORTED_PART_TEXT);
    expect(mark).toHaveAttribute("title", UNSUPPORTED_PART_MESSAGE);
    const line = mark.parentElement as HTMLElement;
    expect(line).toHaveTextContent(UNSUPPORTED_PART_MESSAGE);
    expect(line.classList.contains("decision-unsupported")).toBe(true);
  });

  describe("tables", () => {
    const cell = (id: string, value: string): LayoutNode[] => [
      { id, kind: "paragraph", runs: [text(value)] },
    ];
    const table = (header_rows: number): LayoutNode => ({
      id: "n0",
      kind: "table",
      header_rows,
      runs: [],
      rows: [
        [cell("a", "Name"), cell("b", "Value")],
        [cell("c", "Costs"), cell("d", "None")],
      ],
    });

    it("is a layout table, role presentation, with no header cells and no caption, when no row is a header", () => {
      view(only([table(0)]));
      expect(document.querySelector("table")).toHaveAttribute(
        "role",
        "presentation"
      );
      expect(document.querySelector("th")).toBeNull();
      expect(document.querySelector("caption")).toBeNull();
      expect(screen.queryByRole("table")).toBeNull();
      expect(screen.getByText("Costs")).toBeInTheDocument();
    });

    it("is a real table whose header rows are th scope=col", () => {
      view(only([table(1)]));
      expect(screen.getByRole("table")).toBeInTheDocument();
      const headers = screen.getAllByRole("columnheader");
      expect(headers.map((h) => h.textContent)).toEqual(["Name", "Value"]);
      for (const header of headers) {
        expect(header).toHaveAttribute("scope", "col");
      }
      expect(screen.getAllByRole("cell").map((c) => c.textContent)).toEqual([
        "Costs",
        "None",
      ]);
      expect(document.querySelector("caption")).toBeNull();
    });

    it("draws the boxes inside its cells", () => {
      view(completeDocument());
      expect(tagged("HearingDate").closest("td")).not.toBeNull();
    });
  });

  describe("boxes", () => {
    it("draws a whole-box node as a group holding one textbox of paragraph divs", () => {
      view(completeDocument());
      const block = tagged("Reasons");
      expect(block.classList.contains("decision-blk")).toBe(true);
      expect(block).toHaveAttribute("role", "group");
      const box = within(block).getByRole("textbox", {
        name: "Reasons (from your notes)",
      });
      expect([...box.children].map((c) => c.tagName)).toEqual(["DIV", "DIV"]);
      expect(block).toHaveAttribute("data-kind", "dictated");
      expect(block).toHaveAttribute("data-state", "filled");
    });

    it("draws an inline box as a span with its tag, in the line of the template", () => {
      view(completeDocument());
      const span = tagged("CaseReference");
      expect(span.tagName).toBe("SPAN");
      expect(span).toHaveTextContent("PA/00123/2026");
      expect(span.classList.contains("decision-fv")).toBe(true);
      expect(span.closest("p")).toHaveTextContent(
        "Appeal reference: PA/00123/2026"
      );
    });

    it("gives an inline box its source sentence, hidden, for those who cannot see the margin label (DA-18)", () => {
      view(completeDocument());
      const span = tagged("CaseReference");
      const hidden = span.querySelector(".sr-only");
      expect(hidden).not.toBeNull();
      expect(hidden?.textContent).toMatch(/^ From (Details|your notes): .+\.$/);
      // The printed words are not changed by it.
      expect(span.closest("p")).toHaveTextContent(
        /Appeal reference: PA\/00123\/2026/
      );
    });

    it("does not make an inline box a textbox: only whole-box paragraphs are edited in place (BD-decision-16-10)", () => {
      view(completeDocument());
      const span = tagged("CaseReference");
      expect(span.querySelector('[role="textbox"]')).toBeNull();
      expect(span.closest('[role="textbox"]')).toBeNull();
      expect(span.getAttribute("contenteditable")).toBeNull();
    });

    it("shows a gap's marker with its brackets, on the page as in the file (DA-17)", () => {
      view(incompleteDocument());
      // A required gap is a chip on screen: the same brackets, and a link for a dictated box (DIAAT-541).
      expect(screen.getByText("[Appellant name]")).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Dictate “Reasons”" })
      ).toBeInTheDocument();
      expect(tagged("Appellant")).toHaveAttribute("data-state", "gap");
      // A dictated box the judge can type into shows its marker as the placeholder of an empty textbox.
      const reasons = within(tagged("Reasons")).getByRole("textbox");
      expect(reasons).toHaveAttribute(
        "data-placeholder",
        "[Reasons: nothing dictated yet]"
      );
      expect(reasons).toHaveAttribute(
        "aria-placeholder",
        "[Reasons: nothing dictated yet]"
      );
      expect(reasons).toHaveAttribute("data-empty", "true");
      expect(reasons).toHaveTextContent("");
    });

    it("shows an optional box with nothing to print as a muted chip, inline", () => {
      view(completeDocument());
      // Costs sits in a table cell and has nothing to print.
      const chips = document.querySelectorAll(".decision-chip");
      expect(chips.length).toBe(1);
      expect(chips[0]).toHaveTextContent("Costs");
      expect(chips[0]).toHaveTextContent("optional, not answered");
    });

    it("says what a dependent box waits for when it has nothing", () => {
      const doc = completeDocument();
      doc.blocks.LegalIssues = {
        ...doc.blocks.LegalIssues,
        state: "empty_optional",
        paragraphs: [],
      };
      view(doc);
      expect(tagged("LegalIssues")).toHaveTextContent(
        "Legal issues: filled when “Legal issues chosen” is answered"
      );
    });

    it("prints nothing for a box the preview has no block for", () => {
      const doc = completeDocument();
      delete doc.blocks.Summary;
      view(doc);
      expect(document.querySelector('[data-tag="Summary"]')).toBeNull();
    });

    it("keeps a paragraph's label, indent and runs", () => {
      const doc = completeDocument();
      doc.blocks.LegalIssues = {
        ...doc.blocks.LegalIssues,
        paragraphs: [
          {
            text: "Protection claim",
            label: "(a)",
            left_indent_pt: 36,
            runs: [
              { text: "Protection ", bold: true },
              { text: "claim", italic: true },
            ],
          },
        ],
      };
      view(doc);
      const paragraph = within(tagged("LegalIssues")).getByRole("textbox")
        .firstElementChild as HTMLElement;
      expect(paragraph.style.marginLeft).toBe("36pt");
      expect(paragraph).toHaveTextContent("(a) Protection claim");
      expect(within(paragraph).getByText("Protection").style.fontWeight).toBe(
        "700"
      );
      expect(within(paragraph).getByText("claim").style.fontStyle).toBe(
        "italic"
      );
    });

    it("draws what a later unit adds beside a block, in its slots", () => {
      render(
        <DocumentView
          document={completeDocument()}
          blockExtras={(block) =>
            block.tag === "Reasons"
              ? {
                  source: <span data-testid="source">Your notes</span>,
                  chip: <button type="button">Chip</button>,
                }
              : undefined
          }
        />
      );
      const block = tagged("Reasons");
      expect(within(block).getByTestId("source")).toBeInTheDocument();
      expect(
        within(block).getByRole("button", { name: "Chip" })
      ).toBeInTheDocument();
    });

    it("draws the quotes the document carries, as paragraphs of their box", () => {
      view(twoDayDocument());
      expect(tagged("Evidence")).toHaveTextContent(
        "Ms Okafor said: “I left the village in March 2023.”"
      );
    });
  });

  describe("textboxes (DA-18)", () => {
    it.each([
      ["complete", completeDocument],
      ["incomplete", incompleteDocument],
      ["issued", issuedDocument],
      ["two days with quotes", twoDayDocument],
    ])("holds nothing interactive inside any textbox: %s", (_name, make) => {
      const doc = make();
      const { container } = render(
        <DocumentView
          document={doc}
          blockExtras={() => ({
            source: <span>Label</span>,
            chip: <button type="button">Chip</button>,
          })}
        />
      );
      const boxes = container.querySelectorAll("[role=textbox]");
      expect(boxes.length).toBeGreaterThan(0);
      for (const box of boxes) {
        expect(
          box.querySelectorAll(
            "button, a, input, select, textarea, [tabindex], [role=button], [role=link]"
          )
        ).toHaveLength(0);
        // The chip is a sibling after the textbox, inside the group.
        expect(box.parentElement).toHaveAttribute("role", "group");
        expect(box.parentElement?.querySelector("button")).not.toBeNull();
      }
    });

    it("makes an editable block of an open decision an editable textbox", () => {
      view(completeDocument());
      const box = within(tagged("Reasons")).getByRole("textbox");
      expect(box).toHaveAttribute("contenteditable", "true");
      expect(box).not.toHaveAttribute("aria-readonly");
    });

    it("makes a question box and an issued decision read-only textboxes that keep their role", () => {
      const doc = completeDocument();
      doc.blocks.Reasons = {
        ...doc.blocks.Reasons,
        kind: "question",
        editable: false,
      };
      view(doc);
      const question = within(tagged("Reasons")).getByRole("textbox");
      expect(question).toHaveAttribute("contenteditable", "false");
      expect(question).toHaveAttribute("aria-readonly", "true");
    });

    it("makes every block read-only when the decision is issued or an old version is shown", () => {
      const issued = issuedDocument();
      const { unmount } = view(issued);
      for (const box of screen.getAllByRole("textbox")) {
        expect(box).toHaveAttribute("contenteditable", "false");
        expect(box).toHaveAttribute("aria-readonly", "true");
      }
      unmount();
      // An editable block in a document that carries `view` (an older version) is read only too.
      const old = {
        ...completeDocument(),
        view: { version: 2, current: false },
      };
      view(old);
      for (const box of screen.getAllByRole("textbox")) {
        expect(box).toHaveAttribute("contenteditable", "false");
      }
    });
  });

  it("draws text as text: what a template or a judge wrote is never markup (DA-2)", () => {
    const doc = completeDocument();
    doc.blocks.Reasons = {
      ...doc.blocks.Reasons,
      paragraphs: [{ text: '<img src=x onerror="alert(1)"> **not bold**' }],
    };
    view(doc);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
  });

  it.each([
    ["complete", completeDocument],
    ["incomplete", incompleteDocument],
    ["issued", issuedDocument],
    ["two days with quotes", twoDayDocument],
  ])("has nothing axe reports: %s", async (_name, make) => {
    const { container } = render(
      <main>
        <h2>Decision</h2>
        <DocumentView document={make()} />
      </main>
    );
    const violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

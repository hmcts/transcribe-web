import { readFileSync } from "node:fs";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-540 (where each part came from: margin labels, hidden sentences, the card) and DIAAT-541 AC 3.1
// (the Show answers toggle: view only). The decision client is replaced; the workspace provider is the
// real one, because the toggle's state lives there (DA-16).

const h = vi.hoisted(() => ({ getDecision: vi.fn() }));
vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/hearing/x/decision",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return {
    default: ({
      href,
      children,
      ...props
    }: { href: string; children: React.ReactNode } & Record<string, unknown>) =>
      createElement("a", { href, ...props }, children),
  };
});

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import { DocumentView } from "@/components/workspace/decision/document-view";
import { HowMadeCard } from "@/components/workspace/decision/how-made-card";
import { ShowAnswersToggle } from "@/components/workspace/decision/show-answers-toggle";
import { DictationContextProvider } from "@/components/workspace/dictation/dictation-context";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { DecisionDocument } from "@/lib/decision/types";
import type { HearingRecord } from "@/lib/hearings/records-api";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  incompleteDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = FIXTURE_HEARING_IDS.complete;
const RECORD = { template: { id: "t-1" } } as unknown as HearingRecord;

function tab(doc: DecisionDocument = completeDocument()) {
  h.getDecision.mockResolvedValue(doc);
  return render(
    <HearingWorkspaceProvider
      hearingId={HEARING}
      initialHearing={null}
      initialRecord={RECORD}
    >
      <DictationContextProvider value={null as never}>
        <DecisionTab subject="hearing" />
      </DictationContextProvider>
    </HearingWorkspaceProvider>
  );
}

const block = (tag: string) =>
  document.querySelector(`.decision-blk[data-tag="${tag}"]`) as HTMLElement;
const toggle = () =>
  screen.getByRole("button", { name: /answers from Details/ });

beforeEach(() => {
  h.getDecision.mockReset();
});

describe("the margin label of a block", () => {
  it("is a bold line, then a sub line, then a bar, for each kind of box", async () => {
    tab();
    await screen.findByRole("article");
    const label = (tag: string) =>
      block(tag).querySelector(".decision-src") as HTMLElement;

    expect(label("Evidence").querySelector("b")?.textContent).toBe(
      "Your notes"
    );
    expect(
      label("Evidence").querySelector(".decision-src-sub")?.textContent
    ).toBe("Evidence");
    expect(
      label("Evidence").querySelector(".decision-src-bar")
    ).toHaveAttribute("class", "decision-src-bar bg-blue-500");
    expect(label("Reasons").querySelector(".decision-src-bar")).toHaveAttribute(
      "class",
      "decision-src-bar bg-amber-500"
    );

    // A whole-box Details answer (a paragraph holding only the box).
    const details = document.querySelector(
      '.decision-blk[data-source="details"]'
    ) as HTMLElement;
    expect(details).not.toBeNull();
    expect(details.querySelector(".decision-src b")?.textContent).toBe(
      "Details"
    );
    expect(details.querySelector(".decision-src-bar")).toHaveAttribute(
      "data-color",
      "accent"
    );

    expect(label("LegalIssues").querySelector("b")?.textContent).toBe(
      "BenchNotes"
    );
    expect(
      label("LegalIssues").querySelector(".decision-src-sub")?.textContent
    ).toBe("The wording for each legal issue you chose");
    expect(
      label("LegalIssues").querySelector(".decision-src-bar")
    ).toHaveAttribute("data-color", "text-3");
  });

  it("is screen only: aria-hidden, so the hidden sentence is the one source for assistive technology", async () => {
    tab();
    await screen.findByRole("article");
    for (const label of document.querySelectorAll(".decision-src")) {
      expect(label).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("has a visually hidden sentence that the block's aria-describedby names (DA-18)", async () => {
    tab();
    await screen.findByRole("article");
    const expected: Record<string, string> = {
      Evidence: "From your notes: Evidence.",
      Reasons: "From your notes: Reasons.",
      LegalIssues:
        "Filled in by BenchNotes: The wording for each legal issue you chose.",
      Summary: "Filled in by BenchNotes: A copy of Reasons.",
    };
    for (const [tag, sentence] of Object.entries(expected)) {
      const el = block(tag);
      const id = el.getAttribute("aria-describedby");
      expect(id).toBeTruthy();
      const described = document.getElementById(id as string);
      expect(described?.textContent).toBe(sentence);
      expect(described?.className).toContain("sr-only");
    }
    const details = document.querySelector(
      '.decision-blk[data-source="details"]'
    ) as HTMLElement;
    const sentence = document.getElementById(
      details.getAttribute("aria-describedby") as string
    )?.textContent;
    expect(sentence).toMatch(/^From Details: .+\.$/);
  });

  it("gives every block its own id, even when a box is used twice", async () => {
    tab();
    await screen.findByRole("article");
    const ids = [...document.querySelectorAll(".decision-blk")].map((el) =>
      el.getAttribute("aria-describedby")
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps naming the section when the colours repeat (colour is never the only cue)", async () => {
    const doc = completeDocument();
    doc.blocks.Evidence = {
      ...doc.blocks.Evidence,
      source: { kind: "notes", text: "Seventh section", section_index: 6 },
    };
    tab(doc);
    await screen.findByRole("article");
    const label = block("Evidence").querySelector(
      ".decision-src"
    ) as HTMLElement;
    expect(label.textContent).toContain("Seventh section");
    expect(label.querySelector(".decision-src-bar")?.className).toContain(
      "bg-blue-500"
    );
  });

  it("is drawn by the stylesheet as a margin label, a caption in a narrow column, and not when printed", () => {
    const css = readFileSync("app/globals.css", "utf8");
    // The prototype's margin label: 11px, right-aligned, 110px wide at left -128px, 3px bar.
    expect(css).toMatch(
      /\.decision-doc \.decision-src \{[^}]*left: -128px;[^}]*width: 110px;[^}]*font-size: 11px;[^}]*line-height: 1\.35;/s
    );
    expect(css).toMatch(
      /\.decision-src-bar \{[^}]*right: -12px;[^}]*width: 3px;[^}]*border-radius: 3px;/s
    );
    // A container query on the document's own column, not the viewport.
    expect(css).toMatch(/container: decision-doc \/ inline-size;/);
    expect(css).toMatch(
      /@container decision-doc \(max-width: 839px\) \{[^@]*\.decision-doc \.decision-src \{[^}]*position: static;/s
    );
    // The label is all on the sheet: 152px of margin, less the block's own 6px and the label's 128px.
    // The prototype's 72px left it hanging over the edge.
    expect(css).toMatch(
      /@media screen \{\s*@container decision-doc \(min-width: 840px\) \{[^@]*:has\(> \.decision-blk > \.decision-src\) \{\s*max-width: 840px;\s*padding-left: 152px;/s
    );
    // Inside a table cell there is no margin: the caption, whatever the width.
    expect(css).toMatch(
      /\.decision-doc td \.decision-src,\s*\.decision-doc th \.decision-src \{\s*position: static;/
    );
    // Printed: hidden, in a cell too.
    expect(css).toMatch(
      /@media print \{\s*\.decision-doc \.decision-src,\s*\.decision-doc td \.decision-src,\s*\.decision-doc th \.decision-src \{\s*display: none;/
    );
  });
});

describe("Show answers from Details", () => {
  it("is a toggle button (aria-pressed) whose words read Show, then Hide (AC 3.1.1)", async () => {
    const user = userEvent.setup();
    tab();
    await screen.findByRole("article");
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    expect(toggle()).toHaveTextContent("Show answers from Details");
    await user.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(toggle()).toHaveTextContent("Hide answers from Details");
    await user.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    expect(toggle()).toHaveTextContent("Show answers from Details");
  });

  it("keeps focus on the button after it is pressed, by mouse and by keyboard", async () => {
    const user = userEvent.setup();
    tab();
    await screen.findByRole("article");
    await user.click(toggle());
    expect(toggle()).toHaveFocus();
    toggle().focus();
    await user.keyboard("{Enter}");
    expect(toggle()).toHaveFocus();
    expect(toggle()).toHaveTextContent("Show answers from Details");
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    await user.keyboard(" ");
    expect(toggle()).toHaveFocus();
    expect(toggle()).toHaveTextContent("Hide answers from Details");
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
  });

  it("marks answers from Details, inline and whole-box, only while it is on, with a hidden suffix", async () => {
    const user = userEvent.setup();
    tab();
    await screen.findByRole("article");
    const marked = () => document.querySelectorAll('[data-highlight="true"]');
    expect(marked()).toHaveLength(0);
    expect(
      document.querySelector(".decision-doc .sr-only")?.textContent
    ).not.toContain("(from Details");

    await user.click(toggle());
    const on = [...marked()];
    expect(on.length).toBeGreaterThan(0);
    // Inline answers: a span with the hidden suffix naming the box.
    const inline = on.filter((el) => el.classList.contains("decision-fv"));
    expect(inline.length).toBeGreaterThan(0);
    for (const el of inline) {
      expect(el.getAttribute("data-source")).toBe("details");
      expect(el.querySelector(".sr-only")?.textContent).toBe(
        ` (from Details: ${completeDocument().blocks[el.getAttribute("data-tag") as string].label})`
      );
    }
    // Whole-box answers from Details are marked too.
    expect(on.some((el) => el.classList.contains("decision-blk"))).toBe(true);
    // Everything marked came from Details.
    for (const el of on) expect(el.getAttribute("data-source")).toBe("details");

    await user.click(toggle());
    expect(marked()).toHaveLength(0);
    expect(
      [...document.querySelectorAll(".sr-only")].some((el) =>
        (el.textContent ?? "").includes("(from Details")
      )
    ).toBe(false);
  });

  it("never marks a box BenchNotes or the notes filled in, a gap's marker or an empty box", async () => {
    const user = userEvent.setup();
    tab(incompleteDocument());
    await screen.findByRole("article");
    await user.click(toggle());
    for (const el of document.querySelectorAll('[data-highlight="true"]')) {
      expect(el.getAttribute("data-source")).toBe("details");
      expect(el.getAttribute("data-state")).toBe("filled");
    }
    for (const tag of [
      "LegalIssues",
      "Evidence",
      "Reasons",
      "Summary",
      "Appellant",
    ]) {
      expect(
        document.querySelector(`[data-tag="${tag}"][data-highlight="true"]`)
      ).toBeNull();
    }
  });

  it("tags inline boxes: fv with a title from Details; bn for those BenchNotes derived", () => {
    const doc = completeDocument();
    doc.layout = [
      {
        id: "n0",
        kind: "paragraph",
        runs: [
          { text: "Appellant: " },
          { box: "Appellant" },
          { text: ", issues: " },
          { box: "LegalIssues" },
        ],
      },
    ];
    render(<DocumentView document={doc} showAnswers />);
    const answer = document.querySelector('.decision-fv[data-tag="Appellant"]');
    expect(answer?.getAttribute("title")).toBe("Appellant name — from Details");
    expect(answer?.classList.contains("bn")).toBe(false);
    expect(answer).toHaveAttribute("data-highlight", "true");
    const derived = document.querySelector(
      '.decision-fv[data-tag="LegalIssues"]'
    );
    expect(derived?.classList.contains("bn")).toBe(true);
    expect(derived?.getAttribute("title")).toBe(
      "Legal issues — The wording for each legal issue you chose"
    );
    expect(derived?.hasAttribute("data-highlight")).toBe(false);
    // Not marked, so no "(from Details ...)" suffix; its hidden words are its source sentence (DA-18).
    expect(derived?.querySelector(".sr-only")?.textContent).toBe(
      " Filled in by BenchNotes: The wording for each legal issue you chose."
    );
  });

  it("keeps the template's alignment on a whole-box Details answer while it is on (AC 3.1)", () => {
    const doc = completeDocument();
    doc.layout = [
      {
        id: "n0",
        kind: "paragraph",
        align: "center",
        runs: [{ box: "Appellant" }],
      },
      {
        id: "n1",
        kind: "paragraph",
        align: "right",
        runs: [{ box: "Appellant" }],
      },
    ];
    const text = () =>
      [...document.querySelectorAll(".decision-blk")].map((el) => ({
        align: (el as HTMLElement).style.textAlign,
        paragraphs: [
          ...el.querySelectorAll(":scope > p, :scope > [role=textbox] > div"),
        ].map((p) => ({
          style: p.getAttribute("style"),
          text: p.textContent,
        })),
      }));
    const { unmount } = render(<DocumentView document={doc} />);
    const off = text();
    unmount();
    render(<DocumentView document={doc} showAnswers />);
    const blocks = [...document.querySelectorAll(".decision-blk")];
    expect(blocks.map((el) => (el as HTMLElement).style.textAlign)).toEqual([
      "center",
      "right",
    ]);
    // The mark is a span inside the paragraph, so the paragraph is not narrowed to its text. In a
    // textbox (`decision-16`) the paragraphs are the textbox's own divs, marked by the stylesheet.
    for (const el of blocks) {
      expect(el).toHaveAttribute("data-highlight", "true");
      expect(
        el.querySelector(":scope > p > .decision-ans") ??
          el.querySelector(":scope > [role=textbox] > div")
      ).not.toBeNull();
    }
    // Same alignment, same paragraph styles and same text as with it off.
    expect(text()).toEqual(off);
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).not.toMatch(/fit-content/);
    expect(css).toMatch(
      /\.decision-blk\[data-highlight="true"\] \.decision-ans,[^{]*\{[^}]*box-decoration-break: clone/
    );
  });

  it("is a view only: the document's text and the request count do not change", async () => {
    const user = userEvent.setup();
    tab();
    const article = await screen.findByRole("article");
    const visible = () =>
      [...article.querySelectorAll("p, h3")]
        .map((el) => {
          // What is printed: the hidden words (the source sentence, the marking's suffix) are not.
          const copy = el.cloneNode(true) as HTMLElement;
          for (const hidden of copy.querySelectorAll(".sr-only"))
            hidden.remove();
          return copy.textContent ?? "";
        })
        .join("\n");
    const before = visible();
    const calls = h.getDecision.mock.calls.length;
    await user.click(toggle());
    expect(visible()).toBe(before);
    expect(h.getDecision.mock.calls.length).toBe(calls);
  });

  it("is drawn with a tint and an underline, and a 1px line in forced colours", () => {
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(
      /\[data-highlight="true"\]\.decision-fv[^{]*\{[^}]*background: var\(--bn-accent-soft[^}]*box-shadow: inset 0 -2px 0 var\(--bn-accent/s
    );
    expect(css).toMatch(
      /@media \(forced-colors: active\) \{[\s\S]*\[data-highlight="true"\]\.decision-fv[^{]*\{[^}]*border-bottom: 1px solid CanvasText/
    );
  });

  it("survives a switch to another tab (the state is the workspace's) and resets on a reload", async () => {
    const user = userEvent.setup();
    function Switcher() {
      const [shown, setShown] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setShown(!shown)}>
            Switch tab
          </button>
          {shown ? <ShowAnswersToggle /> : <p>Another tab</p>}
        </>
      );
    }
    const wrap = (children: React.ReactNode) => (
      <HearingWorkspaceProvider
        hearingId={HEARING}
        initialHearing={null}
        initialRecord={RECORD}
      >
        {children}
      </HearingWorkspaceProvider>
    );
    const first = render(wrap(<Switcher />));
    await user.click(toggle());
    expect(toggle()).toHaveTextContent("Hide answers from Details");
    await user.click(screen.getByRole("button", { name: "Switch tab" }));
    expect(screen.getByText("Another tab")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Switch tab" }));
    expect(toggle()).toHaveTextContent("Hide answers from Details");
    first.unmount();
    // A reload mounts a new provider.
    render(wrap(<Switcher />));
    expect(toggle()).toHaveTextContent("Show answers from Details");
  });

  it("still works with no workspace around the tab", async () => {
    const user = userEvent.setup();
    render(<ShowAnswersToggle />);
    await user.click(toggle());
    expect(toggle()).toHaveTextContent("Hide answers from Details");
  });
});

describe("How this document is made", () => {
  it("is an h2 with the four steps and the screen-only sentence, the links going to Details and Notes", async () => {
    tab();
    await screen.findByRole("article");
    const card = screen.getByRole("region", {
      name: "How this document is made",
    });
    expect(within(card).getByRole("heading", { level: 2 }).textContent).toBe(
      "How this document is made"
    );
    const steps = within(card)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(steps).toEqual([
      "Your administrator uploaded the Decision and reasons Word file. Each box in it is filled by one field.",
      "Your answers in Details fill the question boxes.",
      "Your Notes fill the dictated sections.",
      "BenchNotes fills the rest from the legal wording.",
    ]);
    expect(card.querySelector("ol")).not.toBeNull();
    expect(card.textContent).toContain(
      "The margin labels and colours are only on screen. They aren't in the Word document."
    );
    expect(within(card).getByRole("link", { name: "Details" })).toHaveAttribute(
      "href",
      `/hearing/${HEARING}/details`
    );
    expect(within(card).getByRole("link", { name: "Notes" })).toHaveAttribute(
      "href",
      `/hearing/${HEARING}/notes`
    );
    expect(card.querySelector("b")?.textContent).toBe("Decision and reasons");
  });

  it("is the last card of the rail, after whatever the other units put there", async () => {
    h.getDecision.mockResolvedValue(completeDocument());
    render(
      <DictationContextProvider value={null as never}>
        <HearingWorkspaceProvider
          hearingId={HEARING}
          initialHearing={null}
          initialRecord={RECORD}
        >
          <DecisionTab subject="hearing" rail={<section>Checklist</section>} />
        </HearingWorkspaceProvider>
      </DictationContextProvider>
    );
    await screen.findByRole("article");
    const rail = document.querySelector("[data-ask-rail]") as HTMLElement;
    expect([...rail.children].map((c) => c.textContent?.slice(0, 9))).toEqual([
      "Ready to ",
      "Checklist",
      "How this ",
    ]);
  });

  it("points at the live draft's own Details and Notes", () => {
    render(<HowMadeCard templateName="T" hearingId="current" />);
    expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute(
      "href",
      "/hearing/current/details"
    );
    expect(screen.getByRole("link", { name: "Notes" })).toHaveAttribute(
      "href",
      "/hearing/current/notes"
    );
  });

  it("renders a template name as text, never as markup", () => {
    render(
      <HowMadeCard
        templateName="<img src=x onerror=alert(1)>"
        hearingId="current"
      />
    );
    expect(document.querySelector("img")).toBeNull();
    expect(
      screen.getByText("<img src=x onerror=alert(1)>")
    ).toBeInTheDocument();
  });
});

describe("axe", () => {
  it("finds nothing with the labels on, and with Show answers on", async () => {
    const user = userEvent.setup();
    const { container } = tab(incompleteDocument());
    await screen.findByRole("article");
    let violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
    await user.click(toggle());
    violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

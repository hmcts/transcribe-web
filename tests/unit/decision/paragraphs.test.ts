import { describe, expect, it } from "vitest";
import {
  LABEL_ATTRIBUTE,
  readParagraphs,
  renderParagraphs,
  sameParagraphs,
} from "@/lib/decision/paragraphs";

// DIAAT-539 AC 1.2.1: the text of each paragraph is read back out of whatever DOM the browser made
// of the judge's typing; list labels are not words.

function host(html: string): HTMLElement {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
}

describe("readParagraphs", () => {
  it("reads one paragraph per div", () => {
    expect(readParagraphs(host("<div>One</div><div>Two</div>"))).toEqual([
      "One",
      "Two",
    ]);
  });

  it("flattens divs nested in divs", () => {
    expect(
      readParagraphs(
        host("<div>One</div><div><div>Two</div><div>Three</div></div>")
      )
    ).toEqual(["One", "Two", "Three"]);
  });

  it("reads inline elements as part of their paragraph", () => {
    expect(
      readParagraphs(host("<div>A <strong>bold</strong> and <em>it</em></div>"))
    ).toEqual(["A bold and it"]);
  });

  it("reads an empty line held open by a <br> as an empty paragraph, between others", () => {
    expect(
      readParagraphs(host("<div>One</div><div><br></div><div>Three</div>"))
    ).toEqual(["One", "", "Three"]);
  });

  it("does not count the <br> the browser keeps at the end of a line", () => {
    expect(readParagraphs(host("<div>One<br></div><div>Two</div>"))).toEqual([
      "One",
      "Two",
    ]);
  });

  it("splits a paragraph at a <br> between words", () => {
    expect(readParagraphs(host("<div>One<br>Two</div>"))).toEqual([
      "One",
      "Two",
    ]);
  });

  it("drops the empty paragraphs at the end, as the API does, and keeps those inside", () => {
    expect(
      readParagraphs(host("<div>One</div><div><br></div><div><br></div>"))
    ).toEqual(["One"]);
    expect(readParagraphs(host("<div><br></div><div>Two</div>"))).toEqual([
      "",
      "Two",
    ]);
    expect(readParagraphs(host("<div><br></div>"))).toEqual([]);
  });

  it("reads a textbox with nothing in it as no paragraphs", () => {
    expect(readParagraphs(host(""))).toEqual([]);
  });

  it("leaves a list label out, by either mark", () => {
    expect(
      readParagraphs(
        host(
          `<div><span contenteditable="false">(a) </span>Protection claim</div>` +
            `<div><span ${LABEL_ATTRIBUTE}>(b) </span>Humanitarian claim</div>`
        )
      )
    ).toEqual(["Protection claim", "Humanitarian claim"]);
  });

  it("reads a paragraph that holds only its label as empty", () => {
    expect(
      readParagraphs(
        host(
          `<div>One</div><div><span ${LABEL_ATTRIBUTE}>(b) </span><br></div><div>Three</div>`
        )
      )
    ).toEqual(["One", "", "Three"]);
  });

  it("reads text that sits straight in the host, after everything was deleted", () => {
    expect(readParagraphs(host("typed"))).toEqual(["typed"]);
    expect(readParagraphs(host("typed<div>next</div>"))).toEqual([
      "typed",
      "next",
    ]);
  });

  it("keeps a newline and a no-break space that are part of the text", () => {
    expect(readParagraphs(host("<div>line one\nline two end</div>"))).toEqual([
      "line one\nline two end",
    ]);
  });

  it("reads other block elements (a pasted <p> or list) as paragraphs", () => {
    expect(readParagraphs(host("<p>One</p><ul><li>Two</li></ul>"))).toEqual([
      "One",
      "Two",
    ]);
  });
});

describe("sameParagraphs", () => {
  it("compares the words, paragraph by paragraph", () => {
    expect(sameParagraphs(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameParagraphs(["a", "b"], ["a", "c"])).toBe(false);
    expect(sameParagraphs(["a"], ["a", "b"])).toBe(false);
  });

  it("ignores empty paragraphs at the end, not those inside", () => {
    expect(sameParagraphs(["a", ""], ["a"])).toBe(true);
    expect(sameParagraphs([], [""])).toBe(true);
    expect(sameParagraphs(["a", "", "b"], ["a", "b"])).toBe(false);
  });

  it("does not treat a changed space as the same", () => {
    expect(sameParagraphs(["a b"], ["a b"])).toBe(false);
  });
});

describe("renderParagraphs", () => {
  it("draws one div per paragraph, a label as a non-editable span, and reads back the same", () => {
    const el = document.createElement("div");
    renderParagraphs(el, [
      { text: "Protection claim", label: "(a)", left_indent_pt: 36 },
      { text: "Second" },
      { text: "" },
    ]);
    expect([...el.children].map((c) => c.tagName)).toEqual([
      "DIV",
      "DIV",
      "DIV",
    ]);
    const first = el.children[0] as HTMLElement;
    expect(first.style.marginLeft).toBe("36pt");
    const label = first.querySelector("span") as HTMLElement;
    expect(label.getAttribute("contenteditable")).toBe("false");
    expect(label.textContent).toBe("(a) ");
    expect(el.children[2].querySelector("br")).not.toBeNull();
    expect(readParagraphs(el)).toEqual(["Protection claim", "Second"]);
  });

  it("draws runs as styled spans and keeps the paragraph's words", () => {
    const el = document.createElement("div");
    renderParagraphs(el, [
      {
        text: "Bold then italic",
        runs: [
          { text: "Bold ", bold: true },
          { text: "then italic", italic: true },
        ],
      },
    ]);
    const spans = el.querySelectorAll("span");
    expect((spans[0] as HTMLElement).style.fontWeight).toBe("700");
    expect((spans[1] as HTMLElement).style.fontStyle).toBe("italic");
    expect(readParagraphs(el)).toEqual(["Bold then italic"]);
  });

  it("draws text as text, never as markup (DA-2)", () => {
    const el = document.createElement("div");
    renderParagraphs(el, [
      { text: '<img src=x onerror="alert(1)"> {{Judge}}' },
    ]);
    expect(el.querySelector("img")).toBeNull();
    expect(readParagraphs(el)).toEqual([
      '<img src=x onerror="alert(1)"> {{Judge}}',
    ]);
  });

  it("draws one empty paragraph for no paragraphs, so the caret has a place", () => {
    const el = document.createElement("div");
    renderParagraphs(el, []);
    expect(el.children).toHaveLength(1);
    expect(readParagraphs(el)).toEqual([]);
  });

  it("replaces what was there", () => {
    const el = host("<div>old</div>");
    renderParagraphs(el, [{ text: "new" }]);
    expect(readParagraphs(el)).toEqual(["new"]);
  });
});

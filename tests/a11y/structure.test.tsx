import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  expectAccessibleNames,
  expectLabelInName,
  expectNoDuplicateIds,
  expectOneH1,
  expectOneMain,
} from "./structure";

// Markup written as it will be read by a browser, in a container of its own.
const made: HTMLElement[] = [];
function page(html: string): HTMLElement {
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.appendChild(container);
  made.push(container);
  return container;
}
afterEach(() => {
  for (const each of made.splice(0)) each.remove();
});

describe("expectOneMain", () => {
  it("passes with one main, in either form", () => {
    expectOneMain(page("<main>x</main>"));
    expectOneMain(page('<div role="main">x</div>'));
  });

  it("fails with none or two", () => {
    expect(() => expectOneMain(page("<div>x</div>"))).toThrow(/found 0/);
    expect(() => expectOneMain(page("<main>a</main><main>b</main>"))).toThrow(
      /found 2/
    );
  });
});

describe("expectOneH1", () => {
  it("passes with one", () => {
    expectOneH1(page("<h1>Title</h1><h2>More</h2>"));
  });

  it("fails with none or two", () => {
    expect(() => expectOneH1(page("<h2>Title</h2>"))).toThrow(/found 0/);
    expect(() => expectOneH1(page("<h1>a</h1><h1>b</h1>"))).toThrow(/found 2/);
  });
});

describe("expectNoDuplicateIds", () => {
  it("passes when every id is its own", () => {
    expectNoDuplicateIds(page('<p id="a"></p><p id="b"></p>'));
  });

  it("names the id used twice", () => {
    expect(() =>
      expectNoDuplicateIds(
        page('<p id="main-content"></p><p id="main-content"></p>')
      )
    ).toThrow(/main-content/);
  });
});

describe("expectAccessibleNames", () => {
  it("accepts names from text, aria-label, aria-labelledby and a label", () => {
    expectAccessibleNames(
      page(
        `<button>Save</button>
         <button aria-label="Close"></button>
         <span id="t">Menu</span><button aria-labelledby="t"></button>
         <a href="/help">Help</a>
         <label for="n">Name</label><input id="n" />
         <input type="hidden" name="csrf" />
         <select aria-label="Role"></select>
         <textarea aria-label="Notes"></textarea>`
      )
    );
  });

  it("fails for an icon button, a link and a field with no name", () => {
    expect(() =>
      expectAccessibleNames(page("<button><svg></svg></button>"))
    ).toThrow(/button/);
    expect(() => expectAccessibleNames(page('<a href="/x"></a>'))).toThrow(
      /<a>/
    );
    expect(() => expectAccessibleNames(page("<input />"))).toThrow(/<input>/);
  });

  it("leaves out what is hidden from everyone", () => {
    expectAccessibleNames(
      page(
        '<div aria-hidden="true"><button></button></div><button hidden></button>'
      )
    );
  });

  it("does not count an anchor with no href", () => {
    expectAccessibleNames(page("<a></a>"));
  });
});

describe("expectLabelInName", () => {
  it("passes when the name is the visible text, or starts with it", () => {
    const container = page(
      '<button>Save</button><button aria-label="Save changes">Save</button>'
    );
    for (const button of container.querySelectorAll("button"))
      expectLabelInName(button);
  });

  it("ignores case and spacing", () => {
    const container = page(
      '<button aria-label="save   the case">Save the  Case</button>'
    );
    expectLabelInName(container.querySelector("button") as Element);
  });

  it("fails when the name does not start with what is shown", () => {
    const container = page('<button aria-label="Close">Done</button>');
    expect(() =>
      expectLabelInName(container.querySelector("button") as Element)
    ).toThrow(/does not start with its visible text "done"/);
  });

  it("takes the text a field's label shows", () => {
    const container = page(
      '<label for="n">Case reference</label><input id="n" aria-label="Reference" />'
    );
    expect(() =>
      expectLabelInName(
        container.querySelector("input") as Element,
        "Case reference"
      )
    ).toThrow();
    const ok = page('<label for="m">Case reference</label><input id="m" />');
    expectLabelInName(ok.querySelector("input") as Element, "Case reference");
  });

  it("has nothing to compare for an icon button, and skips hidden text", () => {
    expectLabelInName(
      page(
        '<button aria-label="Close"><svg aria-hidden="true"></svg></button>'
      ).querySelector("button") as Element
    );
    expectLabelInName(
      page(
        '<button aria-label="Delete"><span aria-hidden="true">x</span>Delete</button>'
      ).querySelector("button") as Element
    );
  });
});

describe("with a rendered React component", () => {
  it("reads what a component renders", () => {
    const { container } = render(
      <main>
        <h1>Hearings</h1>
        <button type="button">Add</button>
      </main>
    );
    expectOneMain(container);
    expectOneH1(container);
    expectAccessibleNames(container);
    expectNoDuplicateIds(container);
  });
});

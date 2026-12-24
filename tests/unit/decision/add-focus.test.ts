import { beforeEach, describe, expect, it } from "vitest";
import {
  addFocusTarget,
  restoreAddFocus,
  snapshotAddButtons,
} from "@/lib/decision/add-focus";

// DIAAT-541, decision-13b: where focus goes when the Add dialog closes.

function page(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body;
}

const BUTTONS = `
  <p id="decision-text">
    <button data-add-answer="chip" data-tag="A">[A]</button>
    <button data-add-answer="chip" data-tag="B">[B]</button>
    <button data-add-answer="chip" data-tag="C">[C]</button>
  </p>
  <section>
    <h2 id="decision-checklist-heading" tabindex="-1">3 things to finish</h2>
    <button data-add-answer="row" data-tag="A">Add A</button>
    <button data-add-answer="row" data-tag="B">Add B</button>
    <button data-add-answer="row" data-tag="C">Add C</button>
  </section>`;

const el = (selector: string) =>
  document.querySelector(selector) as HTMLElement;

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("snapshotAddButtons", () => {
  it("lists each tag once, in the order of the page, and remembers the opener's kind", () => {
    page(BUTTONS);
    const opener = el('[data-add-answer="row"][data-tag="B"]');
    const snapshot = snapshotAddButtons(document, opener, "B");
    expect(snapshot.order).toEqual(["A", "B", "C"]);
    expect(snapshot.surface).toBe("row");
    expect(snapshot.opener).toBe(opener);
  });

  it("copes with an opener that is not an Add button", () => {
    page(BUTTONS);
    const snapshot = snapshotAddButtons(document, document.body, "B");
    expect(snapshot.surface).toBeNull();
    expect(snapshot.opener).toBe(document.body);
  });

  it("copes with no opener", () => {
    page(BUTTONS);
    const snapshot = snapshotAddButtons(document, null, "B");
    expect(snapshot.opener).toBeNull();
  });
});

describe("addFocusTarget", () => {
  it("is the opener while it is on the page", () => {
    page(BUTTONS);
    const opener = el('[data-add-answer="chip"][data-tag="B"]');
    const snapshot = snapshotAddButtons(document, opener, "B");
    expect(addFocusTarget(document, snapshot)).toBe(opener);
  });

  it("is the next button of the same kind when the opener is gone", () => {
    page(BUTTONS);
    const opener = el('[data-add-answer="row"][data-tag="B"]');
    const snapshot = snapshotAddButtons(document, opener, "B");
    el('[data-add-answer="row"][data-tag="B"]').remove();
    el('[data-add-answer="chip"][data-tag="B"]').remove();
    expect(addFocusTarget(document, snapshot)).toBe(
      el('[data-add-answer="row"][data-tag="C"]')
    );
  });

  it("is a button of the other kind if none of the same kind follows", () => {
    page(BUTTONS);
    const opener = el('[data-add-answer="row"][data-tag="B"]');
    const snapshot = snapshotAddButtons(document, opener, "B");
    el('[data-add-answer="row"][data-tag="B"]').remove();
    el('[data-add-answer="row"][data-tag="C"]').remove();
    expect(addFocusTarget(document, snapshot)).toBe(
      el('[data-add-answer="chip"][data-tag="C"]')
    );
  });

  it("never goes back to a button before the opener", () => {
    page(BUTTONS);
    const opener = el('[data-add-answer="chip"][data-tag="C"]');
    const snapshot = snapshotAddButtons(document, opener, "C");
    el('[data-add-answer="chip"][data-tag="C"]').remove();
    el('[data-add-answer="row"][data-tag="C"]').remove();
    expect(addFocusTarget(document, snapshot)?.id).toBe(
      "decision-checklist-heading"
    );
  });

  it("falls back to the tab's own heading when the checklist is not drawn", () => {
    page(`<h2 id="workspace-decision-heading" tabindex="-1">Decision</h2>
      <button data-add-answer="chip" data-tag="A">[A]</button>`);
    const snapshot = snapshotAddButtons(document, el("[data-add-answer]"), "A");
    el("[data-add-answer]").remove();
    expect(addFocusTarget(document, snapshot)?.id).toBe(
      "workspace-decision-heading"
    );
  });

  it("is null when the page has nowhere to put focus", () => {
    page("<p>nothing</p>");
    expect(
      addFocusTarget(document, {
        opener: null,
        surface: null,
        tag: "A",
        order: ["A"],
      })
    ).toBeNull();
  });
});

describe("restoreAddFocus", () => {
  it("focuses the target and returns it", () => {
    page(BUTTONS);
    const opener = el('[data-add-answer="chip"][data-tag="A"]');
    const snapshot = snapshotAddButtons(document, opener, "A");
    expect(restoreAddFocus(document, snapshot)).toBe(opener);
    expect(document.activeElement).toBe(opener);
  });
});

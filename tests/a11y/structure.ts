// Structure checks for jsdom tests: every shell unit reuses these (DIAAT-566a).
// They look at one rendered container; the page-wide scan is axe's job
// (tests/e2e/a11y/axe.spec.ts).
import { computeAccessibleName } from "dom-accessibility-api";
import { expect } from "vitest";

function hiddenFromEveryone(element: Element): boolean {
  return Boolean(element.closest('[hidden], [aria-hidden="true"]'));
}

function describeElement(element: Element): string {
  const id = element.id ? `#${element.id}` : "";
  const text = (element.textContent ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 40);
  return `<${element.tagName.toLowerCase()}${id}>${text ? ` "${text}"` : ""}`;
}

/** Exactly one main landmark (a `main`, or role="main"). */
export function expectOneMain(container: ParentNode): void {
  const mains = container.querySelectorAll('main, [role="main"]');
  expect(
    mains.length,
    `expected one main landmark, found ${mains.length}`
  ).toBe(1);
}

/** Exactly one h1. */
export function expectOneH1(container: ParentNode): void {
  const headings = container.querySelectorAll(
    'h1, [role="heading"][aria-level="1"]'
  );
  expect(headings.length, `expected one h1, found ${headings.length}`).toBe(1);
}

/** No id used twice (a skip link, a label or an aria-* reference would point at the wrong one). */
export function expectNoDuplicateIds(container: ParentNode): void {
  const seen = new Map<string, number>();
  for (const element of container.querySelectorAll("[id]")) {
    seen.set(element.id, (seen.get(element.id) ?? 0) + 1);
  }
  const twice = [...seen].filter(([, count]) => count > 1).map(([id]) => id);
  expect(twice, `duplicate ids: ${twice.join(", ")}`).toEqual([]);
}

const NAMED = 'button, a[href], input:not([type="hidden"]), select, textarea';

/** Every control and link has an accessible name (4.1.2, 2.4.4). */
export function expectAccessibleNames(container: ParentNode): void {
  const nameless = [...container.querySelectorAll(NAMED)]
    .filter((element) => !hiddenFromEveryone(element))
    .filter((element) => computeAccessibleName(element).trim() === "")
    .map(describeElement);
  expect(nameless, `no accessible name: ${nameless.join("; ")}`).toEqual([]);
}

function normalise(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The text a person sees on an element: its own, less what is hidden from them. */
function visibleText(element: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? "");
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const each = node as Element;
      if (each.matches('[hidden], [aria-hidden="true"], .sr-only')) return;
      for (const child of each.childNodes) walk(child);
    }
  };
  walk(element);
  return parts.join("");
}

/**
 * The accessible name starts with the visible text (AC-X6, 2.5.3 Label in
 * Name), so a person speaking what they see reaches the control. `visible`
 * names the text where it is not the element's own (a field's label). An
 * element with no visible text (an icon button) has nothing to compare.
 */
export function expectLabelInName(element: Element, visible?: string): void {
  const text = normalise(visible ?? visibleText(element));
  if (text === "") return;
  const name = normalise(computeAccessibleName(element));
  expect(
    name.startsWith(text),
    `the name "${name}" of ${describeElement(element)} does not start with its visible text "${text}"`
  ).toBe(true);
}

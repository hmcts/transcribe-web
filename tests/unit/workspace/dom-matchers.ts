import { expect } from "vitest";

// The few DOM matchers the workspace header tests use (the repo has no jest-dom): written here
// rather than adding a dependency.

interface DomMatchers<R = unknown> {
  toHaveAttribute(name: string, value?: string): R;
  toHaveTextContent(text: string | RegExp): R;
  toHaveFocus(): R;
  toBeInTheDocument(): R;
  toBeEnabled(): R;
}

declare module "vitest" {
  interface Assertion<T = any> extends DomMatchers<T> {}
  interface AsymmetricMatchersContaining extends DomMatchers {}
}

function asElement(received: unknown): Element | null {
  return received instanceof Element ? received : null;
}

expect.extend({
  toHaveAttribute(received: unknown, name: string, value?: string) {
    const el = asElement(received);
    const actual = el?.getAttribute(name) ?? null;
    const pass =
      el !== null &&
      actual !== null &&
      (value === undefined || actual === value);
    return {
      pass,
      message: () =>
        `expected element ${pass ? "not " : ""}to have attribute ${name}${
          value === undefined ? "" : `="${value}"`
        }, it has ${actual === null ? "none" : `"${actual}"`}`,
    };
  },
  toHaveTextContent(received: unknown, text: string | RegExp) {
    const content = asElement(received)?.textContent ?? "";
    const pass =
      typeof text === "string" ? content.includes(text) : text.test(content);
    return {
      pass,
      message: () =>
        `expected text ${pass ? "not " : ""}to match ${String(text)}, got "${content}"`,
    };
  },
  toHaveFocus(received: unknown) {
    const pass = received !== null && document.activeElement === received;
    return {
      pass,
      message: () =>
        `expected element ${pass ? "not " : ""}to have focus; focus is on ${
          document.activeElement?.tagName ?? "nothing"
        } "${document.activeElement?.textContent?.slice(0, 40) ?? ""}"`,
    };
  },
  toBeInTheDocument(received: unknown) {
    const el = asElement(received);
    const pass = el?.ownerDocument.contains(el) === true;
    return {
      pass,
      message: () =>
        `expected element ${pass ? "not " : ""}to be in the document`,
    };
  },
  toBeEnabled(received: unknown) {
    const el = asElement(received);
    const pass = el !== null && !(el as HTMLButtonElement).disabled;
    return {
      pass,
      message: () => `expected element ${pass ? "not " : ""}to be enabled`,
    };
  },
});

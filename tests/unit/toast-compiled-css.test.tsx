import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { act, render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { ToastHost } from "@/components/ui/toast-host";
import { toast, toastStore } from "@/lib/toast";

/**
 * Compiles the real `app/globals.css` for the classes the toast host renders and reads the
 * declarations, so a class that Tailwind reads as something else (a colour as a length, a
 * `calc` with the wrong spaces) fails here and not in a browser nobody opened.
 */
let css = "";
beforeAll(async () => {
  const file = path.join(process.cwd(), "app/globals.css");
  const compiler = await compile(readFileSync(file, "utf8"), {
    base: path.dirname(file),
    onDependency: () => undefined,
  });
  render(<ToastHost />);
  act(() => {
    toast.success("A", { action: { label: "Undo" }, description: "d" });
    toast.error("B");
    toast.warning("C");
    toast.info("D");
    toast.promise(new Promise(() => undefined), {
      loading: "E",
      success: "F",
      error: "G",
    });
  });
  const candidates = new Set<string>();
  for (const element of document.querySelectorAll("[class]")) {
    for (const c of element.getAttribute("class")?.split(/\s+/) ?? []) {
      if (c) candidates.add(c);
    }
  }
  act(() => toastStore.reset());
  css = compiler.build([...candidates]);
});

function declarations(selector: string): string {
  const at = css.indexOf(selector);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at), css.indexOf("}", at));
}

describe("compiled CSS of the toast host", () => {
  it("sits 24px above the bottom plus the dock height and the status banner stack", () => {
    const rule = declarations(
      ".bottom-\\[calc\\(24px_\\+_var\\(--dock-h\\,0px\\)_\\+_var\\(--banner-bottom-h\\,0px\\)\\)\\]"
    );
    expect(rule.replace(/\s+/g, "")).toContain(
      "bottom:calc(24px+var(--dock-h,0px)+var(--banner-bottom-h,0px))"
    );
  });

  it("takes surface and text from the toast tokens", () => {
    expect(declarations(".bg-\\[color\\:var\\(--bn-toast-bg\\)\\]")).toContain(
      "background-color: var(--bn-toast-bg)"
    );
    expect(
      declarations(".text-\\[color\\:var\\(--bn-toast-text\\)\\]")
    ).toContain("color: var(--bn-toast-text)");
    expect(css).toContain("var(--bn-toast-action)");
    expect(css).toContain("var(--bn-toast-ok)");
    expect(css).toContain("var(--bn-toast-warn)");
  });

  it("is centred from 761px up and full width below", () => {
    const desktop = (selector: string) => {
      const rule = declarations(selector);
      expect(rule).toContain("width >= 761px");
      return rule;
    };
    expect(desktop(".min-\\[761px\\]\\:left-1\\/2")).toContain(
      "left: calc(1 / 2 * 100%)"
    );
    expect(desktop(".min-\\[761px\\]\\:right-auto")).toContain("right: auto");
    expect(desktop(".min-\\[761px\\]\\:max-w-\\[560px\\]")).toContain(
      "max-width: 560px"
    );
    // below 761px both edges are set, so the container spans the screen
    expect(declarations(".right-2")).toContain("right:");
    expect(declarations(".left-2")).toContain("left:");
    // and the base rules come before the 761px ones, so the larger screen wins
    expect(css.indexOf(".left-2")).toBeLessThan(
      css.indexOf(".min-\\[761px\\]\\:left-1\\/2")
    );
  });

  it("slides in only when motion is allowed, and the keyframes exist", () => {
    expect(css).toContain("prefers-reduced-motion: no-preference");
    expect(css).toContain("bn-toast-rise");
    expect(css).toContain("@keyframes bn-toast-rise");
  });

  it("keeps the container above the page and out of the pointer's way, its toasts not", () => {
    expect(declarations(".z-\\[90\\]")).toContain("z-index: 90");
    expect(declarations(".pointer-events-none")).toContain(
      "pointer-events: none"
    );
    expect(declarations(".pointer-events-auto")).toContain(
      "pointer-events: auto"
    );
  });
});

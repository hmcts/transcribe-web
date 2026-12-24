import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * The banner and the header offset depend on what Tailwind makes of a few arbitrary classes, and
 * on the `hidden` attribute still hiding a `flex` element (the cookie manager shows and hides
 * the banner's parts with that attribute alone). Compile the real `app/globals.css` and read the
 * declarations, as `ui-controls-compiled-css.test.ts` does for the controls.
 */
let css = "";
beforeAll(async () => {
  const file = path.join(process.cwd(), "app/globals.css");
  const compiler = await compile(readFileSync(file, "utf8"), {
    base: path.dirname(file),
    onDependency: () => undefined,
  });
  css = compiler.build([
    "top-[var(--banner-h,0px)]",
    "mt-[calc(var(--chrome-top)_-_var(--banner-h,0px))]",
    "flex",
    "min-w-[min(16rem,100%)]",
    "max-w-[1160px]",
  ]);
});

function rule(selector: string): string {
  const at = css.indexOf(selector);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at), css.indexOf("}", at));
}

describe("compiled CSS of the cookie banner", () => {
  it("puts the fixed legacy header at the banner's visible height", () => {
    expect(rule(".top-\\[var\\(--banner-h\\,0px\\)\\]")).toContain(
      "top: var(--banner-h,0px)"
    );
  });

  it("takes the banner's height off the main's margin, with real spaces round the minus", () => {
    expect(
      rule(
        ".mt-\\[calc\\(var\\(--chrome-top\\)_-_var\\(--banner-h\\,0px\\)\\)\\]"
      )
    ).toContain("margin-top: calc(var(--chrome-top) - var(--banner-h,0px))");
  });

  it("still hides an element with the hidden attribute when it is also a flex container", () => {
    expect(css).toMatch(
      /\[hidden\]:where\(:not\(\[hidden="until-found"\]\)\)\s*\{\s*display:\s*none\s*!important/
    );
  });
});

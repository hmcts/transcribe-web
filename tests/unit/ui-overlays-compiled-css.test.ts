import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { beforeAll, describe, expect, it } from "vitest";
import { dialogPanelClass } from "@/components/ui/overlay";

/**
 * The class-string tests for the dialogs, drawer and menus would still pass if Tailwind
 * compiled a class into something else (a `shadow-[var(--x)]` read as a colour, a
 * `.bn`-prefixed rule that does not out-rank the flag-off one). This compiles the real
 * `app/globals.css` for the classes the files use and reads the declarations
 * (the same method as ui-controls-compiled-css.test.ts).
 */
const FILES = [
  "components/ui/overlay.ts",
  "components/ui/sheet.tsx",
  "components/ui/dropdown-menu.tsx",
  "components/ui/popover.tsx",
  "components/ui/info-popover.tsx",
];

let css = "";
beforeAll(async () => {
  const file = path.join(process.cwd(), "app/globals.css");
  const compiler = await compile(readFileSync(file, "utf8"), {
    base: path.dirname(file),
    onDependency: () => undefined,
  });
  const candidates = new Set<string>();
  for (const f of FILES) {
    const text = readFileSync(path.join(process.cwd(), f), "utf8");
    for (const m of text.matchAll(/"([^"\n]+)"/g)) {
      for (const c of m[1].split(/\s+/)) if (c) candidates.add(c);
    }
  }
  for (const wide of [false, true]) {
    for (const c of dialogPanelClass(wide).split(/\s+/)) candidates.add(c);
  }
  css = compiler.build([...candidates]);
});

/** Escape a class name the way Tailwind writes it in a selector. */
function esc(cls: string): string {
  return cls.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
}

/** The declarations of the first rule whose selector contains `cls`. */
function rule(cls: string): string {
  const at = css.indexOf(esc(cls));
  expect(at, `no rule for ${cls}`).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at), css.indexOf("}", at));
}

describe("compiled CSS of the dialogs, drawer and menus", () => {
  it("the panel reads its width, padding, radius, height and shadow from custom properties", () => {
    expect(rule("max-w-[var(--dlg-w)]")).toContain("max-width: var(--dlg-w)");
    expect(rule("px-[var(--dlg-px)]")).toContain(
      "padding-inline: var(--dlg-px)"
    );
    expect(rule("pt-[var(--dlg-pt)]")).toContain("padding-top: var(--dlg-pt)");
    expect(rule("pb-[var(--dlg-pb)]")).toContain(
      "padding-bottom: var(--dlg-pb)"
    );
    expect(rule("rounded-[var(--dlg-r)]")).toContain(
      "border-radius: var(--dlg-r)"
    );
    expect(rule("max-h-[var(--dlg-max-h)]")).toContain(
      "max-height: var(--dlg-max-h)"
    );
    // Read as a shadow, not a colour.
    expect(rule("shadow-[var(--dlg-shadow)]")).toContain("var(--dlg-shadow)");
    expect(rule("shadow-[var(--dlg-shadow)]")).not.toContain(
      "--tw-shadow-color"
    );
  });

  it("the redesign values sit under .bn and the flag-off ones on the element", () => {
    // Tailwind nests the variant as `.cls { .bn & { ... } }`, which resolves to `.bn .cls`.
    expect(rule("[.bn_&]:[--dlg-w:min(560px,calc(100vw-32px))]")).toContain(
      ".bn &"
    );
    expect(rule("[--dlg-w:32rem]")).toContain("--dlg-w: 32rem");
    expect(rule("[--dlg-w:32rem]")).not.toContain("bn");
    expect(rule("[.bn_&]:[--dlg-w:min(560px,calc(100vw-32px))]")).toContain(
      "--dlg-w: min(560px, calc(100vw - 32px))"
    );
    expect(rule("[.bn_&]:[--dlg-w:min(760px,calc(100vw-32px))]")).toContain(
      "min(760px, calc(100vw - 32px))"
    );
    expect(rule("[.bn_&]:[--dlg-max-h:calc(100vh-14vh-16px)]")).toContain(
      "calc(100vh - 14vh - 16px)"
    );
    expect(rule("[.bn_&]:[--dlg-r:var(--bn-r-xl)]")).toContain(
      "--dlg-r: var(--bn-r-xl)"
    );
    expect(rule("[.bn_&]:[--dlg-shadow:var(--bn-shadow-3)]")).toContain(
      "--dlg-shadow: var(--bn-shadow-3)"
    );
  });

  it("the redesign panel sits 14vh from the top without the -50% shift", () => {
    expect(rule("[.bn_&]:top-[14vh]")).toContain("top: 14vh");
    expect(rule("[.bn_&]:translate-y-0")).toContain(
      "--tw-translate-y: calc(var(--spacing) * 0)"
    );
    // Nested under `.bn &`: higher specificity than the flag-off `top-[50%]`.
    expect(rule("[.bn_&]:top-[14vh]")).toContain(".bn &");
  });

  it("the scrim is 32% ink with a 2px blur under .bn, and the old 80% black without it", () => {
    expect(rule("[.bn_&]:bg-[rgba(15,15,20,.32)]")).toMatch(
      /rgba\(15,\s*15,\s*20,\s*0?\.32\)/
    );
    expect(rule("[.bn_&]:backdrop-blur-[2px]")).toContain("blur(2px)");
    expect(css).toContain("bg-black\\/80");
  });

  it("an unmigrated dialog's children are spaced, but not the marked header, body and footer", () => {
    expect(css).toContain("data-dlg-part");
    const at = css.indexOf("data-dlg-part");
    const chunk = css.slice(Math.max(0, at - 200), at + 200);
    expect(chunk).toContain(":not(");
    expect(chunk).toContain("margin-top");
  });

  it("the drawer reads its width, max width and padding from custom properties", () => {
    expect(rule("w-[var(--sheet-w)]")).toContain("width: var(--sheet-w)");
    expect(rule("sm:max-w-[var(--sheet-max)]")).toContain(
      "max-width: var(--sheet-max)"
    );
    expect(rule("p-[var(--sheet-pad)]")).toContain("padding: var(--sheet-pad)");
    expect(rule("[.bn_&]:[--sheet-w:min(440px,100vw)]")).toContain(
      "--sheet-w: min(440px, 100vw)"
    );
    expect(rule("[.bn_&]:[--sheet-pad:0px]")).toContain("--sheet-pad: 0px");
  });

  it("the menu reads item padding, radius and minimum width from custom properties", () => {
    expect(rule("px-[var(--mi-px)]")).toContain("padding-inline: var(--mi-px)");
    expect(rule("py-[var(--mi-py)]")).toContain("padding-block: var(--mi-py)");
    expect(rule("rounded-[var(--mi-r)]")).toContain(
      "border-radius: var(--mi-r)"
    );
    expect(rule("min-w-[var(--menu-min)]")).toContain(
      "min-width: var(--menu-min)"
    );
    expect(rule("[.bn_&]:[--mi-px:10px]")).toContain("--mi-px: 10px");
    expect(rule("[.bn_&]:[--mi-py:8px]")).toContain("--mi-py: 8px");
    expect(rule("[.bn_&]:[--mi-r:8px]")).toContain("--mi-r: 8px");
    expect(rule("[.bn_&]:[--menu-min:15rem]")).toContain("--menu-min: 15rem");
  });

  it("the check mark and the dot are swapped by .bn alone", () => {
    expect(rule("[.bn_&]:hidden")).toContain("display: none");
    expect(rule("[.bn_&]:block")).toContain("display: block");
    expect(css).toMatch(/\.hidden\s*\{\s*display: none/);
  });
});

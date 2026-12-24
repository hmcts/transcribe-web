import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { beforeAll, describe, expect, it } from "vitest";
import { FIELD_CONTROL } from "@/components/ui/field-control";
import { cn } from "@/lib/utils";

/**
 * As in ui-controls-compiled-css.test.ts: class strings that pass a string test can still
 * compile to nothing. This compiles the real `app/globals.css` for the form controls and
 * the table and reads the declarations (DIAAT-550a, P:128-157, 258-266, 909).
 */
const read = (file: string) =>
  readFileSync(path.join(process.cwd(), file), "utf8");

const classes = (s: string) => s.split(/\s+/).filter(Boolean);

/** Every class-like token in a component source, so the compile sees what it ships. */
function candidatesIn(file: string): string[] {
  const src = read(file);
  return [...src.matchAll(/"([^"\n]*)"/g)].flatMap((m) => classes(m[1]));
}

let css = "";
beforeAll(async () => {
  const file = path.join(process.cwd(), "app/globals.css");
  const compiler = await compile(read("app/globals.css"), {
    base: path.dirname(file),
    onDependency: () => undefined,
  });
  const candidates = new Set<string>(classes(FIELD_CONTROL));
  for (const f of [
    "components/ui/field-control.ts",
    "components/ui/textarea.tsx",
    "components/ui/checkbox.tsx",
    "components/ui/radio-group.tsx",
    "components/ui/switch.tsx",
    "components/ui/label.tsx",
    "components/ui/table.tsx",
    "components/ui/segmented.tsx",
    "components/ui/field.tsx",
    "components/ui/error-summary.tsx",
  ]) {
    for (const c of candidatesIn(f)) candidates.add(c);
  }
  css = compiler.build([...candidates]);
});

function rule(selector: string): string {
  const at = css.indexOf(selector);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at), css.indexOf("}", at));
}

describe("compiled CSS of the form controls", () => {
  it("the field height and radius read properties; 38 px and radius 7 are under .bn only", () => {
    expect(rule(".h-\\[var\\(--field-h\\)\\]")).toContain(
      "height: var(--field-h)"
    );
    expect(rule(".rounded-\\[var\\(--field-r\\)\\]")).toContain(
      "border-radius: var(--field-r)"
    );
    // flag off: the old 40 px, on the element itself with no .bn in front
    expect(rule(".\\[--field-h\\:2\\.5rem\\]")).toContain("--field-h: 2.5rem");
    expect(rule(".\\[--field-h\\:2\\.5rem\\]")).not.toContain("bn");
    // redesign: 38 px
    expect(css).toMatch(
      /\.\\\[\\\.bn_\\&\\\]\\:\\\[--field-h\\:2\\\.375rem\\\]/
    );
    expect(css).toContain("--field-h: 2.375rem");
  });

  it("a caller's own height replaces the property class", () => {
    const merged = cn(FIELD_CONTROL, "h-9 rounded-full");
    expect(merged).toContain("h-9");
    expect(merged).not.toContain("h-[var(--field-h)]");
    expect(merged).toContain("rounded-full");
    expect(merged).not.toContain("rounded-[var(--field-r)]");
  });

  it("aria-invalid draws a 2 px destructive border, and only under .bn", () => {
    expect(css).toMatch(/\.bn .*aria-invalid.*true/s);
    expect(css).toMatch(
      /aria-invalid[^{]*\{[^}]*border-(?:style|width): ?(?:var\(--tw-border-style\)|2px)/
    );
    expect(css).toContain("border-color: hsl(var(--destructive))");
  });

  it("readonly reads as fixed text: a dashed border and the surface-2 background, under .bn", () => {
    expect(css).toMatch(/\[readonly\]/);
    expect(css).toMatch(/border-style: dashed/);
    expect(css).toContain("var(--bn-surface-2)");
  });

  it("a textarea is 90 px at least under .bn and 80 px with it off", () => {
    expect(rule(".min-h-\\[var\\(--ta-min-h\\)\\]")).toContain(
      "min-height: var(--ta-min-h)"
    );
    expect(css).toContain("--ta-min-h: 90px");
    expect(css).toContain("--ta-min-h: 80px");
    // flag off keeps text-sm's own 1.25rem line height; an `inherit` here would be invalid
    // (no parent defines --ta-lh) and fall back to the page's 1.5.
    expect(css).toContain("--ta-lh: 1.25rem");
    expect(css).not.toContain("--ta-lh: inherit");
    expect(css).toContain("--ta-lh: 1.55");
  });

  it("checkbox and radio are 18 px under .bn, 16 px with it off", () => {
    expect(rule(".w-\\[var\\(--check\\)\\]")).toContain("width: var(--check)");
    expect(rule(".h-\\[var\\(--check\\)\\]")).toContain("height: var(--check)");
    expect(css).toContain("--check: 18px");
    expect(css).toContain("--check: 1rem");
  });

  it("the switch is 40 px under .bn and 44 px with it off, knob 18 and 20", () => {
    expect(css).toContain("--sw-w: 2.5rem");
    expect(css).toContain("--sw-w: 2.75rem");
    expect(css).toContain("--sw-knob: 18px");
    expect(css).toContain("--sw-shift: 16px");
    expect(rule(".w-\\[var\\(--sw-w\\)\\]")).toContain("width: var(--sw-w)");
  });

  it("the label is 13 px / 560 under .bn", () => {
    expect(rule(".text-\\[length\\:var\\(--label-fs\\)\\]")).toContain(
      "font-size: var(--label-fs)"
    );
    expect(rule(".font-\\[weight\\:var\\(--label-fw\\)\\]")).toContain(
      "font-weight: var(--label-fw)"
    );
    expect(css).toContain("--label-fs: 13px");
    expect(css).toContain("--label-fw: 560");
  });

  it("table header is 12 px / 600 and cells are 13 px by 16 px under .bn", () => {
    expect(css).toContain("--th-fs: 12px");
    expect(css).toContain("--th-fw: 600");
    expect(css).toContain("--th-p: 10px 16px");
    expect(css).toContain("--cell-p: 13px 16px");
    expect(rule(".p-\\[var\\(--cell-p\\)\\]")).toContain(
      "padding: var(--cell-p)"
    );
    expect(rule(".p-\\[var\\(--th-p\\)\\]")).toContain("padding: var(--th-p)");
  });

  it("the error summary has a 3 px border in the danger colour with a fallback", () => {
    expect(rule(".border-\\[3px\\]")).toContain("3px");
    expect(css).toMatch(/var\(--bn-danger,\s*hsl\(var\(--destructive\)\)\)/);
  });
});

describe("the new and rewritten files use tokens only (S-0.1)", () => {
  it.each([
    "components/ui/field-control.ts",
    "components/ui/field.tsx",
    "components/ui/error-summary.tsx",
    "components/ui/segmented.tsx",
    "components/ui/switch.tsx",
    "components/ui/table.tsx",
    "components/ui/checkbox.tsx",
    "components/ui/radio-group.tsx",
    "components/ui/textarea.tsx",
    "components/ui/label.tsx",
  ])("%s has no literal colour", (file) => {
    const src = read(file)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/\brgba?\(/);
    expect(src).not.toMatch(/\bhsla?\(\s*\d/);
    expect(src).not.toMatch(
      /\b(?:bg|text|border|ring|fill|stroke)-(?:white|black|(?:red|green|blue|amber|yellow|orange|slate|gray|zinc|neutral|stone)-\d{2,3})\b/
    );
  });
});

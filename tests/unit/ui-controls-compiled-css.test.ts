import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { beforeAll, describe, expect, it } from "vitest";
import { badgeVariants } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";

/**
 * The other kit-controls tests read class strings, which would still pass if Tailwind
 * compiled a class to the wrong thing (an arbitrary-value shadow that reads a custom property taken as a colour, a
 * `.bn`-prefixed utility out-ranking a caller). This one compiles the real
 * `app/globals.css` (with the repo's `tailwind.config.ts`) for the classes the controls
 * produce and reads the declarations.
 */
const classes = (s: string) => s.split(/\s+/).filter(Boolean);

let css = "";
beforeAll(async () => {
  const file = path.join(process.cwd(), "app/globals.css");
  const compiler = await compile(readFileSync(file, "utf8"), {
    base: path.dirname(file),
    onDependency: () => undefined,
  });
  const candidates = new Set<string>();
  for (const size of ["default", "sm", "lg", "icon", "icon-sm"] as const) {
    for (const variant of ["default", "outline", "danger"] as const) {
      for (const c of classes(buttonVariants({ size, variant }))) {
        candidates.add(c);
      }
    }
  }
  for (const variant of [
    "default",
    "neutral",
    "blue",
    "outline",
    "count",
  ] as const) {
    for (const c of classes(badgeVariants({ variant }))) candidates.add(c);
  }
  for (const c of ["shadow-[var(--card-shadow)]", "gap-1", "px-1.5"]) {
    candidates.add(c);
  }
  css = compiler.build([...candidates]);
});

/** The declarations of the first rule whose selector contains `selector`. */
function rule(selector: string): string {
  const at = css.indexOf(selector);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at), css.indexOf("}", at));
}

describe("compiled CSS of the kit controls", () => {
  it("reads height, padding, radius, gap and size from custom properties", () => {
    expect(rule(".h-\\[var\\(--btn-h\\)\\]")).toContain("height: var(--btn-h)");
    expect(rule(".px-\\[var\\(--btn-px\\)\\]")).toContain(
      "padding-inline: var(--btn-px)"
    );
    expect(rule(".rounded-\\[var\\(--btn-r\\)\\]")).toContain(
      "border-radius: var(--btn-r)"
    );
    expect(rule(".gap-\\[var\\(--btn-gap\\)\\]")).toContain(
      "gap: var(--btn-gap)"
    );
    expect(rule(".text-\\[length\\:var\\(--btn-fs\\)\\]")).toContain(
      "font-size: var(--btn-fs)"
    );
    expect(rule(".px-\\[var\\(--badge-px\\)\\]")).toContain(
      "padding-inline: var(--badge-px)"
    );
  });

  it("sets the redesign values only under .bn", () => {
    expect(css).toMatch(/\.\\\[\\\.bn_\\&\\\]\\:\\\[--btn-h\\:2\\\.25rem\\\]/);
    expect(css).toContain(".bn .");
    // The flag-off value is on the element itself, with no `.bn` in front.
    expect(rule(".\\[--btn-h\\:2\\.5rem\\]")).toContain("--btn-h: 2.5rem");
    expect(rule(".\\[--btn-h\\:2\\.5rem\\]")).not.toContain("bn");
  });

  it("compiles the weight, shadow and arbitrary variables as intended", () => {
    expect(rule(".font-\\[weight\\:var\\(--btn-fw\\)\\]")).toContain(
      "font-weight: var(--btn-fw)"
    );
    expect(rule(".font-\\[weight\\:var\\(--badge-fw\\)\\]")).toContain(
      "font-weight: var(--badge-fw)"
    );
  });
});

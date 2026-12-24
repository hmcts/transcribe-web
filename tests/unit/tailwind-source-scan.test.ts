import path from "node:path";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { describe, expect, it } from "vitest";

/**
 * Tailwind 4 scans every non-ignored file in the repo for class candidates, comments
 * included. A comment that writes an arbitrary-value class with a placeholder inside it
 * is read as a real class and compiled to CSS that does not parse, and Turbopack then
 * rejects `app/globals.css` and every page with it. This scans the repo the way the
 * build does, compiles what it finds, and fails on any declaration or selector that
 * carries a literal `...` placeholder.
 */
describe("Tailwind source scan", () => {
  it("finds no class candidate in the repo that compiles to a placeholder", async () => {
    const root = process.cwd();
    const file = path.join(root, "app/globals.css");
    const scanner = new Scanner({
      sources: [{ base: root, pattern: "**/*", negated: false }],
    });
    const candidates = scanner.scan();
    const placeholders = candidates.filter((c) =>
      /\(\.\.\.\)|\[\.\.\.\]/.test(c)
    );

    const { readFileSync } = await import("node:fs");
    const compiler = await compile(readFileSync(file, "utf8"), {
      base: path.dirname(file),
      onDependency: () => undefined,
    });
    const css = compiler.build(candidates);

    expect(
      placeholders,
      "Reword the comment so no arbitrary-value class is written with a placeholder in it"
    ).toEqual([]);
    expect(css).not.toMatch(/\(\.\.\.\)/);
    // The scan reads the whole repository, which takes over 5 s on a loaded machine.
  }, 60_000);
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * DIAAT-550a, D24 (shell-26-toast-migration): toasts come from `@/lib/toast`, shown by
 * `components/ui/toast-host.tsx`. Nothing imports, requires or mocks `sonner` any more, and a
 * call site added later that reaches for it fails here with its path.
 */

const ROOT = join(__dirname, "..", "..");
const DIRS = ["app", "components", "providers", "hooks", "lib", "tests"];
const EXTENSIONS = /\.(?:[cm]?[jt]sx?)$/;
// The quoted module name, with or without a subpath: "sonner", 'sonner/...'.
const SONNER = /["'`]sonner(?:\/[^"'`]*)?["'`]/;

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path));
    else if (EXTENSIONS.test(name)) found.push(path);
  }
  return found;
}

describe("no file imports sonner", () => {
  const files = DIRS.flatMap((dir) => sourceFiles(join(ROOT, dir)));
  const self = relative(ROOT, __filename);

  it("scans the source it is meant to", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.some((f) => f.endsWith("lib/toast.ts"))).toBe(true);
  });

  it("finds no import, require or mock of sonner under app, components, providers, hooks, lib or tests", () => {
    const offenders = files
      .map((file) => relative(ROOT, file))
      .filter((file) => file !== self)
      .filter((file) => SONNER.test(readFileSync(join(ROOT, file), "utf8")));
    expect(offenders, `still using sonner: ${offenders.join(", ")}`).toEqual(
      []
    );
  });

  it("is not a dependency", () => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, "package.json"), "utf8")
    );
    expect(manifest.dependencies).not.toHaveProperty("sonner");
    expect(manifest.devDependencies).not.toHaveProperty("sonner");
  });

  it("keeps the wrapper deleted", () => {
    expect(
      files.some((f) => relative(ROOT, f) === "components/ui/sonner.tsx")
    ).toBe(false);
  });
});

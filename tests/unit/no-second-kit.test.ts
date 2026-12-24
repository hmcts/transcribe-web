import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

// DIAAT-550d: recording used to carry its own copy of the UI kit. It was deleted once the
// last transcript files moved to `components/ui`. This keeps it from coming back and keeps
// anything from importing it, by the alias path, a bare path or a relative path. Comments
// do not name the deleted path either: they say the behaviour came from the retired
// recording kit.

const root = join(__dirname, "../..");
const SCANNED_DIRS = [
  "app",
  "components",
  "lib",
  "providers",
  "hooks",
  "tests",
];
// Built from parts so that this file does not contain the path it guards against.
const SECOND_KIT = join("components", "recording", "u" + "i");

function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, found);
    else if (/\.(ts|tsx|js|jsx|mjs|mts)$/.test(name)) found.push(path);
  }
  return found;
}

/** Every string literal that follows `from`, `import(`, `require(`, `vi.mock(` or the like. */
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bvi\.(?:mock|doMock|unmock|importActual|importMock|requireActual)\s*\(\s*)(["'`])([^"'`\n]+)\1/g;

function resolvesToSecondKit(specifier: string, fromFile: string): boolean {
  let target: string;
  if (specifier.startsWith("@/")) target = join(root, specifier.slice(2));
  else if (specifier.startsWith("."))
    target = resolve(dirname(fromFile), specifier);
  else if (specifier.startsWith("components/")) target = join(root, specifier);
  else return false;
  const rel = normalize(relative(root, target));
  return rel === SECOND_KIT || rel.startsWith(SECOND_KIT + sep);
}

describe("the second UI kit is gone", () => {
  it("has no folder", () => {
    expect(existsSync(join(root, SECOND_KIT))).toBe(false);
  });

  it("is imported by no file under app, components, lib, providers, hooks or tests", () => {
    const offenders: string[] = [];
    let scanned = 0;
    for (const dir of SCANNED_DIRS) {
      for (const file of walk(join(root, dir))) {
        scanned += 1;
        const text = readFileSync(file, "utf8");
        for (const match of text.matchAll(SPECIFIER)) {
          if (resolvesToSecondKit(match[2], file)) {
            offenders.push(`${relative(root, file)}: ${match[2]}`);
          }
        }
      }
    }
    expect(scanned).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });

  it("is named by no comment or string either (they say the retired recording kit, with no path)", () => {
    const needle = SECOND_KIT.split(sep).join("/");
    const offenders: string[] = [];
    for (const dir of SCANNED_DIRS) {
      for (const file of walk(join(root, dir))) {
        if (readFileSync(file, "utf8").includes(needle)) {
          offenders.push(relative(root, file));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("recognises the alias, bare and relative forms (the check itself)", () => {
    const from = join(root, "components/recording/transcript/x.tsx");
    const kit = "components/recording/u" + "i";
    expect(resolvesToSecondKit(`@/${kit}/button`, from)).toBe(true);
    expect(resolvesToSecondKit(`${kit}/button`, from)).toBe(true);
    expect(resolvesToSecondKit("../u" + "i/button", from)).toBe(true);
    expect(resolvesToSecondKit("../../u" + "i/button", from)).toBe(false);
    expect(resolvesToSecondKit("@/components/ui/button", from)).toBe(false);
    expect(resolvesToSecondKit("react", from)).toBe(false);
  });
});

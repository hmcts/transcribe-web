import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// DIAAT-550b, AC-X9, S-0.2: one `main` and one skip link on every page. The layout renders
// both (app/layout.tsx, components/shell), so nothing under app/, components/ or providers/
// may add another. A page that did would give a screen reader two main landmarks and a
// keyboard user two skip links, and a second `id="main-content"` is a duplicate id.

const ROOT = path.resolve(__dirname, "../..");
const DIRECTORIES = ["app", "components", "providers"];

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) found.push(...sourceFiles(full));
    else if (/\.(tsx|ts|jsx|js)$/.test(entry)) found.push(full);
  }
  return found;
}

const FILES = DIRECTORIES.flatMap((name) =>
  sourceFiles(path.join(ROOT, name))
).map((full) => ({
  file: path.relative(ROOT, full).split(path.sep).join("/"),
  text: readFileSync(full, "utf8"),
}));

/** Files that may hold a main landmark or its id, and why. */
const MAIN_ALLOWED = new Set([
  "app/layout.tsx", // (through components/shell/chrome-frame.tsx, below)
  "components/shell/chrome-frame.tsx", // the signed-in page's one main
  "components/shell/bare-shell.tsx", // the pre-context screens' one main
  "components/layout/public-shell.tsx", // the signed-out branch's one main (content-1)
  // Replaces the root layout (it renders its own <html> and <body>), so the layout's main is not
  // on the page: this is that page's one main (shell-27).
  "app/global-error.tsx",
]);

const SKIP_LINK_ALLOWED = new Set([
  "components/shell/skip-link.tsx",
  "components/layout/public-shell.tsx",
]);

/** Code, not comments: a comment may say "<main>" to explain why there is none. */
function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

describe("landmarks: one main, one skip link", () => {
  it("scans the source it claims to", () => {
    expect(FILES.length).toBeGreaterThan(100);
    expect(FILES.map((f) => f.file)).toContain("app/layout.tsx");
  });

  it('has `<main`, `role="main"` or `id="main-content"` only where the one main is built', () => {
    const offenders = FILES.filter(({ file }) => !MAIN_ALLOWED.has(file))
      .filter(({ text }) => {
        const code = withoutComments(text);
        return (
          /<main[\s>]/.test(code) ||
          /role=["']main["']/.test(code) ||
          /id=["']main-content["']/.test(code)
        );
      })
      .map(({ file }) => file);
    expect(
      offenders,
      `a second main landmark in: ${offenders.join(", ")}`
    ).toEqual([]);
  });

  it('the one main is `<main id="main-content" tabIndex={-1}>` in the frame and the bare shell', () => {
    for (const file of [
      "components/shell/chrome-frame.tsx",
      "components/shell/bare-shell.tsx",
    ]) {
      const text = FILES.find((f) => f.file === file)?.text ?? "";
      expect(text, file).toMatch(/<main\s+id="main-content"\s+tabIndex=\{-1\}/);
    }
  });

  it('has the text "Skip to main content" only in the one skip link, the public shell', () => {
    const offenders = FILES.filter(({ file }) => !SKIP_LINK_ALLOWED.has(file))
      .filter(({ text }) =>
        withoutComments(text).includes("Skip to main content")
      )
      .map(({ file }) => file);
    expect(offenders, `a second skip link in: ${offenders.join(", ")}`).toEqual(
      []
    );
  });

  it("has no leftover pages on the allow-list", () => {
    // Help and Your details dropped theirs in shell-10; /unauthorised was deleted in shell-17.
    expect(MAIN_ALLOWED.has("app/unauthorised/page.tsx")).toBe(false);
    expect(MAIN_ALLOWED.has("app/help/page.tsx")).toBe(false);
    expect(MAIN_ALLOWED.has("app/your-details/page.tsx")).toBe(false);
    // The allow-list is not a place to park new pages.
    expect([...MAIN_ALLOWED].filter((f) => f.startsWith("app/page"))).toEqual(
      []
    );
  });
});

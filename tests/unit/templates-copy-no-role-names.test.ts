import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// P-12 / DIAAT-384: the copy of the redesigned Templates screens names no role ("the Legal Text
// Manager keeps it..."). A person reads what they can do, not who else holds a role. This reads
// the source of every component of the redesigned screens, drops the comments (they may say
// whom a thing belongs to), joins the wrapped lines of the JSX text, and fails on a role name.
//
// `field-configuration.tsx` is left out: it is the live editor's engine (components/admin/
// templates-editor.tsx renders it) and keeps its live copy; the redesigned screens do not render it.

const DIR = join(process.cwd(), "components/admin/templates");
const LIVE_ENGINE = new Set(["field-configuration.tsx"]);

const ROLE_NAMES = [
  /Legal\s+Text\s+Manager/i,
  /Jurisdiction(?:al)?\s+(?:Super\s*)?Administrator/i,
  /Super\s*Administrator/i,
  /Text\s+Manager/i,
  /Service\s+Manager/i,
  /Court\s+Manager/i,
];

const withoutComments = (code: string) =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
    .replace(/\s+/g, " ");

describe("the copy of the redesigned Templates screens", () => {
  const files = readdirSync(DIR).filter(
    (f) => f.endsWith(".tsx") && !LIVE_ENGINE.has(f)
  );

  it("reads the components it checks", () => {
    expect(files).toContain("question-settings.tsx");
    expect(files).toContain("setting-controls.tsx");
  });

  it.each(files)("%s names no role", (file) => {
    const text = withoutComments(readFileSync(join(DIR, file), "utf8"));
    for (const role of ROLE_NAMES) expect(text).not.toMatch(role);
  });
});

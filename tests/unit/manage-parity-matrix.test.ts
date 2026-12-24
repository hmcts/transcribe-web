import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import matrix from "../fixtures/manage-parity-matrix.json";

// DIAAT-547, manageother-30-parity-a11y-pack (S-0.4): the Manage parity matrix. One row per live
// behaviour of specs/manage-other.md section 3 ("Parity risks: live behaviour that must not
// regress"), each pointing at the test that covers it. A row with no evidence, or evidence that
// names a file or a test that is not there, fails here: the matrix cannot go stale quietly.
// The same rows are in decisions/manageother-30-parity-a11y-pack.md for people to read.

interface Evidence {
  kind: "web" | "api" | "manual";
  file?: string;
  test?: string;
  note?: string;
}
interface Row {
  risk: number;
  behaviour: string;
  evidence: Evidence[];
}

const rows = matrix.rows as Row[];
const ROOT = join(__dirname, "../..");
// The API repository: BN_API_ROOT, else next to this checkout, else next to the worktrees folder
// (it is not in the web pipeline). With BN_REQUIRE_API=1 (the coordinator's run) a missing API
// repository FAILS the API test instead of skipping it, so API rows are never passed unverified.
const REQUIRE_API = process.env.BN_REQUIRE_API === "1";
const API_ROOT = [
  process.env.BN_API_ROOT,
  join(ROOT, "../transcribe-api-redesign"),
  join(ROOT, "../../transcribe-api-redesign"),
].find((candidate) => candidate && existsSync(candidate));

/** A test title as it is written in a file: quotes unescaped, white space collapsed. */
const flatten = (text: string) =>
  text
    .replace(/\\(["'`])/g, "$1")
    .replace(/["'`]\s*\+\s*["'`]/g, "")
    .replace(/\s+/g, " ");

/**
 * The tests a file really declares: `it("title"`, `test("title"` and their `.each(...)(` forms, with
 * their modifiers. A title in a comment is not a declaration; a skipped or todo test is declared
 * but is not evidence.
 */
function declaredTests(source: string): { title: string; live: boolean }[] {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/["'`]\s*\+\s*["'`]/g, "")
    .replace(/\s+/g, " ");
  const pattern =
    /(?<![\w.])(?:it|test)((?:\.[A-Za-z]+)*)(?:\((?:[^()]|\([^()]*\))*\))?\(\s*(["'`])((?:\\.|(?!\2)[^\\])*)\2/g;
  const found: { title: string; live: boolean }[] = [];
  for (const match of code.matchAll(pattern)) {
    const modifiers = match[1].split(".");
    found.push({
      title: flatten(match[3]),
      live: !modifiers.includes("skip") && !modifiers.includes("todo"),
    });
  }
  return found;
}

/**
 * Whether a Python file defines `def <name>(` (or `async def`) at the start of a line, indented or
 * not, outside a comment: a name in a comment, a string or the middle of a line is not a test.
 */
function declaresPythonTest(source: string, name: string): boolean {
  if (!/^[A-Za-z_]\w*$/.test(name)) return false;
  const code = source.replace(/^\s*#.*$/gm, "");
  return new RegExp(
    `^[ \\t]*(?:async[ \\t]+)?def[ \\t]+${name}[ \\t]*\\(`,
    "m"
  ).test(code);
}

/** The number of risks in specs/manage-other.md section 3. */
const RISKS = 21;

describe("the Manage parity matrix", () => {
  it("has a row for each of the 21 parity risks", () => {
    const covered = new Set(rows.map((row) => row.risk));
    for (let risk = 1; risk <= RISKS; risk += 1) {
      expect(covered.has(risk), `risk ${risk} has no row`).toBe(true);
    }
    expect(Math.max(...covered)).toBe(RISKS);
  });

  it("gives every row a behaviour and at least one piece of evidence", () => {
    for (const row of rows) {
      expect(row.behaviour.length, `risk ${row.risk}`).toBeGreaterThan(10);
      expect(
        row.evidence.length,
        `risk ${row.risk}: ${row.behaviour} has no test and no manual check`
      ).toBeGreaterThan(0);
    }
  });

  it("points every web row at a file and a test that exist", () => {
    const missing: string[] = [];
    for (const row of rows) {
      for (const item of row.evidence.filter((e) => e.kind === "web")) {
        const path = join(ROOT, item.file ?? "");
        if (!item.file || !existsSync(path)) {
          missing.push(`risk ${row.risk}: no file ${item.file}`);
          continue;
        }
        const declared = declaredTests(readFileSync(path, "utf8"));
        const titled = declared.filter(
          (d) => item.test && d.title === flatten(item.test)
        );
        if (titled.length === 0) {
          missing.push(
            `risk ${row.risk}: ${item.file} declares no it/test "${item.test}" (a title in a comment does not count)`
          );
        } else if (!titled.some((d) => d.live)) {
          missing.push(
            `risk ${row.risk}: ${item.file} has "${item.test}" only as it.skip or it.todo`
          );
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("points every API row at a test of the API repository (skipped, and said so, when it is not next to this one; fails with BN_REQUIRE_API=1)", (context) => {
    if (!API_ROOT) {
      if (REQUIRE_API) {
        throw new Error(
          "BN_REQUIRE_API=1 and the API repository was not found: set BN_API_ROOT"
        );
      }
      context.skip();
      return;
    }
    const missing: string[] = [];
    for (const row of rows) {
      for (const item of row.evidence.filter((e) => e.kind === "api")) {
        const path = join(API_ROOT, item.file ?? "");
        if (!item.file || !existsSync(path)) {
          missing.push(`risk ${row.risk}: no API file ${item.file}`);
          continue;
        }
        if (!declaresPythonTest(readFileSync(path, "utf8"), item.test ?? "")) {
          missing.push(`risk ${row.risk}: ${item.file} has no ${item.test}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("names a manual check with what was done, never an empty note", () => {
    for (const row of rows) {
      for (const item of row.evidence.filter((e) => e.kind === "manual")) {
        expect((item.note ?? "").length, `risk ${row.risk}`).toBeGreaterThan(
          20
        );
      }
    }
  });
});

describe("the pointer check can fail", () => {
  it("counts a declared test, and not a title in a comment, a skip or a todo", () => {
    const probe = [
      '// it("in a line comment", () => {});',
      '/* test("in a block comment", () => {}); */',
      'it.skip("is skipped", () => {});',
      'test.todo("is a todo");',
      'it("is live", () => {});',
      'it.each([1, 2])("is live for $n", () => {});',
      "it(",
      '  "is live over " +',
      '    "two lines",',
      "  () => {}",
      ");",
    ].join("\n");
    const found = declaredTests(probe);
    expect(found.filter((d) => d.live).map((d) => d.title)).toEqual([
      "is live",
      "is live for $n",
      "is live over two lines",
    ]);
    expect(found.filter((d) => !d.live).map((d) => d.title)).toEqual([
      "is skipped",
      "is a todo",
    ]);
  });
});

describe("the API pointer check can fail", () => {
  it("counts a def at the start of a line, and not a name in a comment, a string or a longer name", () => {
    const probe = [
      "# def in_a_comment(self):",
      'note = "def in_a_string("',
      "def test_real(self):",
      "    async def test_nested(self):",
      "def test_real_but_longer(self):",
    ].join("\n");
    expect(declaresPythonTest(probe, "in_a_comment")).toBe(false);
    expect(declaresPythonTest(probe, "in_a_string")).toBe(false);
    expect(declaresPythonTest(probe, "test_real")).toBe(true);
    expect(declaresPythonTest(probe, "test_nested")).toBe(true);
    expect(declaresPythonTest(probe, "test_rea")).toBe(false);
    expect(declaresPythonTest(probe, "test_real(x) or (")).toBe(false);
  });
});

describe("parity checks with no earlier test", () => {
  it("mounts the feedback provider, and so its dialog, once at the root above every page", () => {
    const layout = readFileSync(join(ROOT, "app/layout.tsx"), "utf8");
    const provider = readFileSync(join(ROOT, "providers/feedback.tsx"), "utf8");
    const open = layout.indexOf("<FeedbackProvider");
    const close = layout.indexOf("</FeedbackProvider>");
    expect(open).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(open);
    // The page (`children`) is inside it, so the dialog and a recording in progress outlive a page change.
    expect(layout.slice(open, close)).toContain("{children}");
    // The provider draws the dialog itself, once, and Manage mounts no dialog of its own.
    expect(provider.match(/<FeedbackDialog/g)).toHaveLength(1);
    for (const file of [
      "components/manage/feedback-table.tsx",
      "components/admin/feedback-panel.tsx",
    ]) {
      expect(readFileSync(join(ROOT, file), "utf8"), file).not.toContain(
        "<FeedbackDialog"
      );
    }
  });
});

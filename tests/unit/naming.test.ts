import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// DIAAT-553b, D19, D21, D25: the retired product names stay out of what a person reads, and
// the service has one support contact. A guard, not a style rule: it reads the parsed source,
// so a comment, an identifier or the cookie name never trips it, and a string literal, a
// template, JSX text or an attribute value does.

const ROOT = path.resolve(__dirname, "../..");
const SCANNED_DIRECTORIES = ["app", "components", "lib", "providers", "hooks"];

/** The retired names as a person reads them. "Judicial Transcribe" needs the space: the cookie name and the address have none. */
const RETIRED_NAMES: { name: string; pattern: RegExp }[] = [
  { name: "ET Hearing", pattern: /\bET Hearings?\b/i },
  { name: "Batch Audio Transcription", pattern: /Batch Audio Transcription/i },
  { name: "Subtitle ET", pattern: /Subtitle ET/i },
  { name: "Judicial Transcribe", pattern: /Judicial\s+Transcribe/i },
  { name: "Bench Notes (two words)", pattern: /Bench Notes/ },
];

/**
 * The second support address, matched with a lookbehind for a letter and case-sensitively:
 * the real contact "JudicialTranscribe@justice.gov.uk" contains "Transcribe@justice.gov.uk".
 */
const SECOND_ADDRESS = /(?<![A-Za-z])transcribe@justice\.gov\.uk/;

/**
 * Any service address in text a person reads: the one contact lives in lib/support-contact.ts
 * only. Addresses at other organisations (the ICO and the data protection officer in the privacy
 * notice) are not support contacts.
 */
const ANY_ADDRESS = /[A-Za-z0-9._%+-]+@justice\.gov\.uk/i;

type Allowed = { file: string; text: string; reason: string };

/**
 * Text that matches a rule and is meant to stay. Every entry has a reason, and a test fails
 * on an entry that no longer matches anything, so the list cannot grow stale.
 * The cookie name `judicial-transcribe-cookie-preferences` (D25) and the support address
 * `JudicialTranscribe@justice.gov.uk` need no entry: the patterns above do not match them.
 */
const ALLOWED: Allowed[] = [
  {
    file: "components/admin/user-picker.tsx",
    text: "first.last@justice.gov.uk",
    reason:
      "A placeholder showing the shape of a colleague's email address in a search box. It is not a contact.",
  },
  {
    file: "lib/manage/role-holders.ts",
    text: "name@justice.gov.uk",
    reason:
      "The spec's example of the email format in a validation message; not a contact address.",
  },
  {
    file: "components/manage/people/add-roles-drawer.tsx",
    text: "name@justice.gov.uk",
    reason:
      "The same spec example of the email format, in the Add roles drawer's validation message; not a contact address.",
  },
  {
    file: "lib/manage/wording-map.ts",
    text: "Subtitle ET",
    reason:
      "The prototype's own explanation for the old help subtitle key (P:4057), copied exactly as the spec asks: it quotes the sample value the prototype's ET had set. It is not the retired product name. The copy owner confirms the line (spec section 5, item 5).",
  },
];

/** The one file that may hold a support address (D21). */
const CONTACT_FILE = "lib/support-contact.ts";

type Hit = { file: string; rule: string; text: string };

/** The pieces of text in a source file that a person can read: strings, templates, JSX text. */
function readableText(source: string, fileName: string) {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const pieces: { text: string; jsx: boolean }[] = [];
  const visit = (node: ts.Node) => {
    // A module path is not read by anyone.
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      return;
    }
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      pieces.push({ text: node.text, jsx: false });
    } else if (ts.isJsxText(node)) {
      pieces.push({ text: node.text, jsx: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return pieces;
}

/** Everything the guard objects to in one file, before the allow-list is applied. */
function findProblems(source: string, file: string): Hit[] {
  const hits: Hit[] = [];
  const add = (rule: string, text: string) => hits.push({ file, rule, text });

  // A second address anywhere in the file, comments included: nobody should copy it forward.
  const second = SECOND_ADDRESS.exec(source);
  if (second) add("second support address", second[0]);

  for (const { text, jsx } of readableText(source, file)) {
    const trimmed = text.trim();
    for (const { name, pattern } of RETIRED_NAMES) {
      const found = pattern.exec(text);
      if (found) add(`retired name: ${name}`, found[0]);
    }
    // A label or pill: the whole text of a string or of a piece of JSX, never a word in a sentence
    // and never an identifier (NEW_HEARING_HREF is not text).
    if (trimmed === "Beta") add("Beta label", trimmed);
    if (jsx && /\bNEW\b/.test(text)) add("NEW label", trimmed);
    if (!jsx && trimmed === "NEW") add("NEW label", trimmed);
    const address = ANY_ADDRESS.exec(text);
    if (address && file !== CONTACT_FILE) {
      add("justice.gov.uk address outside lib/support-contact.ts", address[0]);
    }
  }
  return hits;
}

function sourceFiles(directory: string): string[] {
  return readdirSync(path.join(ROOT, directory), {
    withFileTypes: true,
  }).flatMap((entry) => {
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(relative);
    return /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")
      ? [relative]
      : [];
  });
}

const FILES = SCANNED_DIRECTORIES.flatMap(sourceFiles);
const ALL_HITS = FILES.flatMap((file) =>
  findProblems(readFileSync(path.join(ROOT, file), "utf8"), file)
);
const isAllowed = (hit: Hit) =>
  ALLOWED.some(
    (entry) => entry.file === hit.file && hit.text.includes(entry.text)
  );

describe("retired names and the one support contact (DIAAT-553b)", () => {
  it("scans the source (a guard that reads no files would pass)", () => {
    expect(FILES.length).toBeGreaterThan(200);
    expect(FILES).toContain("app/recording/page.tsx");
    expect(FILES).toContain("hooks/use-page-title.ts");
    expect(FILES).toContain("providers/jurisdiction.tsx");
  });

  it("finds no retired name, label or second support address in what a person reads", () => {
    const unexpected = ALL_HITS.filter((hit) => !isAllowed(hit));
    expect(
      unexpected.map((hit) => `${hit.file}: ${hit.rule} ("${hit.text}")`)
    ).toEqual([]);
  });

  it("keeps the README to one contact too", () => {
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    expect(SECOND_ADDRESS.test(readme)).toBe(false);
    expect(readme).toContain("JudicialTranscribe@justice.gov.uk");
  });

  it("has a reason for every allowed entry, and no entry that matches nothing", () => {
    for (const entry of ALLOWED) {
      expect(entry.reason.length).toBeGreaterThan(20);
      expect(
        ALL_HITS.some(
          (hit) => hit.file === entry.file && hit.text.includes(entry.text)
        ),
        `${entry.file} no longer holds "${entry.text}": remove the entry`
      ).toBe(true);
    }
  });

  it("keeps the cookie name (D25: renaming it resets every user's consent)", () => {
    const analytics = readFileSync(
      path.join(ROOT, "lib/analytics-consent.ts"),
      "utf8"
    );
    expect(analytics).toContain('"judicial-transcribe-cookie-preferences"');
    expect(findProblems(analytics, "lib/analytics-consent.ts")).toEqual([]);
  });
});

describe("the guard itself", () => {
  const problems = (source: string, file = "components/example.tsx") =>
    findProblems(source, file).map((hit) => hit.rule);

  it.each([
    ['const a = "ET Hearing";', "retired name: ET Hearing"],
    ["const a = 'Your ET hearings';", "retired name: ET Hearing"],
    [
      "const a = `Batch Audio Transcription`;",
      "retired name: Batch Audio Transcription",
    ],
    ["const a = `" + "$" + "{x} Subtitle ET`;", "retired name: Subtitle ET"],
    ['const a = "Judicial Transcribe";', "retired name: Judicial Transcribe"],
    [
      'const a = "Welcome to Bench Notes";',
      "retired name: Bench Notes (two words)",
    ],
    ['const a = "Beta";', "Beta label"],
    ["const a = <span>Beta</span>;", "Beta label"],
    ["const a = <span>NEW</span>;", "NEW label"],
    ["const a = <b>Try it: NEW</b>;", "NEW label"],
    ['const a = <Pill label="Subtitle ET" />;', "retired name: Subtitle ET"],
    ['const a = "transcribe@justice.gov.uk";', "second support address"],
    ['const a = "mailto:transcribe@justice.gov.uk";', "second support address"],
    [
      'const a = "help@justice.gov.uk";',
      "justice.gov.uk address outside lib/support-contact.ts",
    ],
  ])("fails on %s", (source, rule) => {
    expect(problems(source)).toContain(rule);
  });

  it.each([
    'const NEW_HEARING_HREF = "/hearings/new";',
    'const status = "new";',
    'const COOKIE = "judicial-transcribe-cookie-preferences";',
    'const a = "dpo@cabinetoffice.gov.uk";',
    "// Bench Notes, ET Hearing, transcribe is a comment about the old names\nconst a = 1;",
    "const a = <span>BenchNotes</span>;",
    "const a = <p>A beta version of the news</p>;",
    'import x from "@/components/Judicial Transcribe";',
  ])("lets this through: %s", (source) => {
    expect(problems(source)).toEqual([]);
  });

  it("lets the real address through the lookbehind but fails on the second one", () => {
    expect(SECOND_ADDRESS.test("JudicialTranscribe@justice.gov.uk")).toBe(
      false
    );
    expect(SECOND_ADDRESS.test("judicialtranscribe@justice.gov.uk")).toBe(
      false
    );
    expect(SECOND_ADDRESS.test("transcribe@justice.gov.uk")).toBe(true);
    expect(SECOND_ADDRESS.test("Transcribe@justice.gov.uk")).toBe(false);
  });

  it("does not call the real contact a second address, but wants it in the one contact file", () => {
    const source = 'const a = "JudicialTranscribe@justice.gov.uk";';
    expect(problems(source)).toEqual([
      "justice.gov.uk address outside lib/support-contact.ts",
    ]);
  });

  it("allows an address in the one contact file only", () => {
    const source = 'export const A = "JudicialTranscribe@justice.gov.uk";';
    expect(problems(source, "lib/support-contact.ts")).toEqual([]);
    expect(problems(source)).toContain(
      "justice.gov.uk address outside lib/support-contact.ts"
    );
  });
});

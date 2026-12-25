import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// DIAAT-565a: docs/system-states.md, the documented trigger of every system state. Each state's own
// look and words are tested by the test its row names.

const doc = readFileSync(join(process.cwd(), "docs/system-states.md"), "utf8");
const rows = doc
  .split("\n")
  .filter((line) => line.startsWith("| "))
  // The header row; the divider starts "|-" and is already left out.
  .slice(1)
  .map((line) => line.replace(/^\| | \|$/g, "").split(" | "));

describe("docs/system-states.md", () => {
  it("has a row for every system state", () => {
    expect(rows.map((row) => row[0])).toEqual([
      "Loading",
      "Could not load",
      "Signing in",
      "No access yet",
      "Account deactivated",
      "Not available in your role",
      "Not available in this jurisdiction",
      "Changed in another tab",
      "Signed out while working",
      "Offline",
      "Something went wrong",
      "Signed out page",
      "Not found",
      "Template no longer offered",
      "Templates couldn’t load",
      "Dictation switched off",
      "Recording in progress: switch blocked",
    ]);
  });

  it("gives every row a component, a role, a title, a way to trigger it and a test", () => {
    for (const row of rows) {
      expect(row, row[0]).toHaveLength(6);
      for (const cell of row) expect(cell.trim(), row[0]).not.toBe("");
    }
  });

  it("names a unit test file that exists, in every row", () => {
    for (const row of rows) {
      const named = [
        ...row[5].matchAll(/`?(tests\/unit\/[\w.-]+\.tsx?)`?/g),
      ].map((match) => match[1]);
      // The first test of a row may be written as a bare file name after "tests/unit/".
      const bare = [...row[5].matchAll(/`([\w-]+\.test\.tsx?)`/g)].map(
        (match) => `tests/unit/${match[1]}`
      );
      const files = [...named, ...bare];
      expect(files.length, row[0]).toBeGreaterThan(0);
      for (const file of files) {
        expect(
          existsSync(join(process.cwd(), file)),
          `${row[0]}: ${file}`
        ).toBe(true);
      }
    }
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * S-0.1: "all buttons, inputs, badges, cards ... come from components/ui and use design
 * tokens only (no hard-coded colours or spacing)". The files this unit adds or rewrites
 * contain no hex colour, rgb(), hsl() with literals or named colour utility.
 */
const FILES = [
  "button",
  "badge",
  "card",
  "skeleton",
  "status-badge",
  "notice",
  "progress",
  "empty-state",
  "kbd",
].map((f) => path.join(process.cwd(), "components/ui", `${f}.tsx`));

describe("kit controls use tokens only", () => {
  it.each(FILES)("%s has no literal colour", (file) => {
    const src = readFileSync(file, "utf8")
      // comments may quote a hex or ratio while explaining a choice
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

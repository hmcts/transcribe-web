/**
 * A small reader for app/bn-tokens.css, for the token tests. It is not a CSS parser: it
 * strips comments, walks the braces, and returns each rule with the at-rules around it.
 * That is enough because the file is plain (no nesting inside rules).
 */
import fs from "node:fs";
import path from "node:path";

export const TOKENS_CSS_PATH = path.join(process.cwd(), "app", "bn-tokens.css");
export const GLOBALS_CSS_PATH = path.join(process.cwd(), "app", "globals.css");

export interface CssRule {
  /** The selector list, split on commas, trimmed. */
  selectors: string[];
  declarations: Record<string, string>;
  /** The at-rule preludes around the rule, outermost first, e.g. `media (forced-colors: active)`. */
  context: string[];
}

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function splitDeclarations(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of body.split(";")) {
    const i = part.indexOf(":");
    if (i === -1) continue;
    const name = part.slice(0, i).trim();
    const value = part
      .slice(i + 1)
      .replace(/\s+/g, " ")
      .trim();
    if (name) out[name] = value;
  }
  return out;
}

export function parseRules(css: string): CssRule[] {
  const text = stripComments(css);
  const rules: CssRule[] = [];

  function walk(start: number, end: number, context: string[]): void {
    let i = start;
    while (i < end) {
      const open = text.indexOf("{", i);
      if (open === -1 || open >= end) return;
      // Statements such as `@import "x";` end in `;` and have no block: skip past them.
      const head = text.slice(i, open);
      const prelude = head.slice(head.lastIndexOf(";") + 1).trim();
      // Find the matching close brace.
      let depth = 1;
      let j = open + 1;
      while (j < end && depth > 0) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}") depth--;
        j++;
      }
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith("@")) {
        walk(open + 1, j - 1, [...context, prelude.slice(1).trim()]);
      } else {
        rules.push({
          selectors: prelude
            .split(",")
            // A comma inside :where(...) or :not(...) is not a selector break; none of ours
            // are split by this because we re-join on unbalanced parentheses below.
            .reduce<string[]>((acc, piece) => {
              const last = acc[acc.length - 1];
              if (last !== undefined && depthOf(last) > 0) {
                acc[acc.length - 1] = `${last},${piece}`;
              } else {
                acc.push(piece);
              }
              return acc;
            }, [])
            .map((s) => s.replace(/\s+/g, " ").trim())
            .filter(Boolean),
          declarations: splitDeclarations(body),
          context,
        });
      }
      i = j;
    }
  }

  function depthOf(s: string): number {
    let d = 0;
    for (const c of s) {
      if (c === "(") d++;
      else if (c === ")") d--;
    }
    return d;
  }

  walk(0, text.length, []);
  return rules;
}

export function readTokensCss(): string {
  return fs.readFileSync(TOKENS_CSS_PATH, "utf8");
}

export function readGlobalsCss(): string {
  return fs.readFileSync(GLOBALS_CSS_PATH, "utf8");
}

const LIGHT = ".bn";
const DARK = [".bn.dark", ".dark .bn"];

function declarationsFor(
  rules: CssRule[],
  selectors: string[]
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (rule.context.length > 0) continue;
    if (
      rule.selectors.length === selectors.length &&
      selectors.every((s) => rule.selectors.includes(s))
    ) {
      Object.assign(out, rule.declarations);
    }
  }
  return out;
}

export interface TokenSet {
  light: Record<string, string>;
  dark: Record<string, string>;
}

/** Every declaration of the light block (`.bn`) and the dark block (`.bn.dark, .dark .bn`). */
export function readThemeBlocks(css = readTokensCss()): TokenSet {
  const rules = parseRules(css);
  return {
    light: declarationsFor(rules, [LIGHT]),
    dark: declarationsFor(rules, DARK),
  };
}

/** The five toast tokens, from the `:root` and `.dark` blocks. */
export function readToastBlocks(css = readTokensCss()): TokenSet {
  const rules = parseRules(css);
  return {
    light: declarationsFor(rules, [":root"]),
    dark: declarationsFor(rules, [".dark"]),
  };
}

/** A `--bn-<name>` colour in a theme; dark falls back to light when dark does not redefine it. */
export function tokenColour(
  set: TokenSet,
  theme: "light" | "dark",
  name: string
): string {
  const key = `--bn-${name}`;
  const value = set[theme][key] ?? set.light[key];
  if (value === undefined) throw new Error(`token ${key} is not defined`);
  return value;
}

// ---- colour maths ----

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`not a 6-digit hex colour: ${hex}`);
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort(
    (x, y) => y - x
  );
  return (hi + 0.05) / (lo + 0.05);
}

/** Hex to `[h, s, l]` with h in degrees and s, l in percent. */
export function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s * 100, l * 100];
}

/** `"225.2 71.2% 49%"` to `[225.2, 71.2, 49]`. */
export function parseHslTriplet(value: string): [number, number, number] {
  const m = /^(-?[\d.]+) ([\d.]+)% ([\d.]+)%$/.exec(value.trim());
  if (!m) throw new Error(`not an "H S% L%" triplet: ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** `"225.2 71.2% 49%"` to `#rrggbb`. */
export function hslTripletToHex(value: string): string {
  const [h, sPct, lPct] = parseHslTriplet(value);
  const s = sPct / 100;
  const l = lPct / 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

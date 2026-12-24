import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  hslTripletToHex,
  parseRules,
  readThemeBlocks,
  readToastBlocks,
  readTokensCss,
  type TokenSet,
  tokenColour,
} from "./token-css";

/**
 * AC-X11: text needs 4.5:1, non-text (borders of controls, focus, icons) needs 3:1, in light
 * and dark. The figures are read from app/bn-tokens.css, not copied, so a changed hex that
 * breaks a pair fails here and the failure names the pair. `figure` is the ratio recorded
 * in specs/shell-kit.md (shell-5-tokens), checked to within 0.06.
 */

const WHITE = "#ffffff";

type Side = string; // a token name, or a #hex literal

interface Pair {
  fg: Side;
  bg: Side;
  min: 4.5 | 3;
  /** Figures from the spec, [light, dark]; omit where the spec gives none. */
  figure?: [number, number];
}

const PAIRS: Pair[] = [
  // Text, 4.5:1
  { fg: "text", bg: "bg", min: 4.5, figure: [15.9, 17.1] },
  { fg: "text", bg: "surface", min: 4.5 },
  { fg: "text-2", bg: "surface", min: 4.5, figure: [7.4, 7.7] },
  { fg: "text-2", bg: "bg", min: 4.5 },
  { fg: "text-3", bg: "surface-3", min: 4.5, figure: [5.0, 5.3] },
  { fg: "text-3", bg: "surface", min: 4.5 },
  { fg: "text-3", bg: "surface-2", min: 4.5 },
  { fg: "text", bg: "surface-2", min: 4.5 },
  { fg: "text-2", bg: "surface-2", min: 4.5 },
  { fg: "text-3", bg: "bg", min: 4.5 },
  { fg: "accent-text", bg: "accent-soft", min: 4.5, figure: [7.2, 7.0] },
  { fg: "accent-text", bg: "surface", min: 4.5 },
  { fg: WHITE, bg: "accent", min: 4.5, figure: [6.6, 5.1] },
  { fg: WHITE, bg: "accent-hover", min: 4.5, figure: [8.2, 6.2] },
  { fg: "success", bg: "success-soft", min: 4.5, figure: [5.9, 7.7] },
  { fg: "warning", bg: "warning-soft", min: 4.5, figure: [4.8, 7.6] },
  { fg: "danger", bg: "danger-soft", min: 4.5, figure: [4.9, 5.9] },
  // Semantic text on the plain surfaces (not only on its own soft background).
  { fg: "success", bg: "surface", min: 4.5 },
  { fg: "success", bg: "surface-2", min: 4.5 },
  { fg: "warning", bg: "surface", min: 4.5 },
  { fg: "warning", bg: "surface-2", min: 4.5 },
  { fg: "danger", bg: "surface", min: 4.5 },
  { fg: "danger", bg: "surface-2", min: 4.5 },
  // The solid danger button: white on danger-solid, in both themes (5.65:1).
  { fg: WHITE, bg: "danger-solid", min: 4.5, figure: [5.7, 5.7] },
  // Non-text, 3:1
  { fg: "border-input", bg: "surface", min: 3, figure: [3.4, 3.9] },
  { fg: "border-input", bg: "bg", min: 3, figure: [3.2, 4.1] },
  { fg: "focus", bg: "bg", min: 3, figure: [6.1, 6.9] },
  { fg: "focus", bg: "surface", min: 3 },
  { fg: "accent", bg: "surface", min: 3 },
  { fg: "rec", bg: "surface", min: 3 },
  { fg: "sp-1", bg: "surface", min: 3 },
  { fg: "sp-2", bg: "surface", min: 3 },
  { fg: "sp-3", bg: "surface", min: 3 },
  { fg: "sp-4", bg: "surface", min: 3 },
  { fg: "sp-5", bg: "surface", min: 3 },
];

const TOAST_PAIRS: Pair[] = [
  { fg: "toast-text", bg: "toast-bg", min: 4.5, figure: [15.5, 12.8] },
  { fg: "toast-action", bg: "toast-bg", min: 4.5, figure: [9.5, 7.8] },
  { fg: "toast-ok", bg: "toast-bg", min: 3 },
  { fg: "toast-warn", bg: "toast-bg", min: 3 },
];

const THEMES = ["light", "dark"] as const;

function resolve(
  set: TokenSet,
  theme: "light" | "dark",
  side: Side
): { hex: string; label: string } {
  if (side.startsWith("#")) return { hex: side, label: side };
  return { hex: tokenColour(set, theme, side), label: `--bn-${side}` };
}

function check(set: TokenSet, theme: "light" | "dark", pair: Pair): void {
  const fg = resolve(set, theme, pair.fg);
  const bg = resolve(set, theme, pair.bg);
  const ratio = contrastRatio(fg.hex, bg.hex);
  expect(
    ratio,
    `${theme}: ${fg.label} (${fg.hex}) on ${bg.label} (${bg.hex}) is ${ratio.toFixed(2)}:1, needs ${pair.min}:1`
  ).toBeGreaterThanOrEqual(pair.min);
  if (pair.figure) {
    const want = pair.figure[theme === "light" ? 0 : 1];
    // The spec rounds to one decimal; 9.45 may be written 9.4 or 9.5.
    expect(
      Math.abs(ratio - want),
      `${theme}: ${fg.label} on ${bg.label} is ${ratio.toFixed(2)}:1, the spec records ${want}`
    ).toBeLessThanOrEqual(0.06);
  }
}

describe("contrast of the BenchNotes tokens (AC-X11)", () => {
  const set = readThemeBlocks();

  for (const theme of THEMES) {
    describe(theme, () => {
      it.each(
        PAIRS.map((p) => [`${p.fg} on ${p.bg}`, p] as const)
      )("%s", (_name, pair) => {
        check(set, theme, pair);
      });
    });
  }

  describe("toast (dark in both themes)", () => {
    const toast = readToastBlocks();
    for (const theme of THEMES) {
      it.each(
        TOAST_PAIRS.map((p) => [`${p.fg} on ${p.bg}`, p] as const)
      )(`${theme}: %s`, (_name, pair) => {
        check(toast, theme, pair);
      });
    }
  });

  it("the prototype's dark danger button would fail, which is why danger-solid exists", () => {
    // White on the dark text-and-tint danger colour is 2.80:1. If this ever passes, the
    // token is no longer needed; until then the button must use danger-solid.
    const darkDanger = tokenColour(set, "dark", "danger");
    expect(contrastRatio(WHITE, darkDanger)).toBeLessThan(4.5);
    expect(tokenColour(set, "dark", "danger-solid")).not.toBe(darkDanger);
  });

  it("the test fails a pair that is too weak (guards the guard)", () => {
    const weak: TokenSet = {
      light: { "--bn-text-3": "#999999", "--bn-surface": "#ffffff" },
      dark: {},
    };
    expect(() =>
      check(weak, "light", { fg: "text-3", bg: "surface", min: 4.5 })
    ).toThrow(/--bn-text-3 .* on --bn-surface .* needs 4.5:1/);
  });

  it("every token the pairs name exists in both themes", () => {
    for (const pair of PAIRS) {
      for (const side of [pair.fg, pair.bg]) {
        if (side.startsWith("#")) continue;
        for (const theme of THEMES) {
          expect(() => tokenColour(set, theme, side)).not.toThrow();
        }
      }
    }
  });
});

/**
 * The shadcn-mapped colours used AS TEXT by the live pages (`text-primary`, `text-destructive`,
 * `text-muted-foreground`, `text-foreground`) on the surfaces they sit on. These are not the
 * --bn-* tokens, so the pairs above never covered them. `override` names the --bn token that
 * an un-layered dark rule in bn-tokens.css substitutes for the text colour.
 */
const SHADCN_TEXT: { fg: string; override?: { dark: string } }[] = [
  { fg: "--primary", override: { dark: "accent-text" } },
  { fg: "--destructive", override: { dark: "danger" } },
  { fg: "--muted-foreground" },
  { fg: "--foreground" },
];
const SHADCN_SURFACES = ["--background", "--card", "--muted"];

function shadcnHex(set: TokenSet, theme: "light" | "dark", name: string) {
  const triplet = set[theme][name] ?? set.light[name];
  if (triplet === undefined) throw new Error(`${name} is not defined`);
  return hslTripletToHex(triplet);
}

describe("shadcn variables used as text (AC-X11)", () => {
  const set = readThemeBlocks();

  it("the gap is real: dark --primary as raw text fails on the dark surfaces", () => {
    // Why the override rule exists. If this ever passes, the rule can go.
    for (const bg of SHADCN_SURFACES) {
      expect(
        contrastRatio(
          shadcnHex(set, "dark", "--primary"),
          shadcnHex(set, "dark", bg)
        ),
        bg
      ).toBeLessThan(4.5);
    }
  });

  for (const theme of THEMES) {
    describe(theme, () => {
      for (const { fg, override } of SHADCN_TEXT) {
        for (const bg of SHADCN_SURFACES) {
          it(`${fg} text on ${bg}${theme === "dark" && override ? ` (as --bn-${override.dark})` : ""}`, () => {
            const bgHex = shadcnHex(set, theme, bg);
            const raw = shadcnHex(set, theme, fg);
            const fgHex =
              theme === "dark" && override
                ? tokenColour(set, "dark", override.dark)
                : raw;
            const ratio = contrastRatio(fgHex, bgHex);
            expect(
              ratio,
              `${theme}: ${fg} (${fgHex}) on ${bg} (${bgHex}) is ${ratio.toFixed(2)}:1, needs 4.5:1`
            ).toBeGreaterThanOrEqual(4.5);
          });
        }
      }
    });
  }

  it("the dark override rule exists and points at those tokens", () => {
    const rules = parseRules(readTokensCss()).filter(
      (r) => r.context.length === 0 && r.declarations.color
    );
    const colourFor = (sel: string) =>
      rules.find((r) => r.selectors.includes(sel))?.declarations.color;
    for (const sel of [
      ".bn.dark .text-primary",
      ".dark .bn .text-primary",
      ".bn.dark .hover\\:text-primary:hover",
    ]) {
      expect(colourFor(sel), sel).toBe("var(--bn-accent-text)");
    }
    for (const sel of [
      ".bn.dark .text-destructive",
      ".dark .bn .text-destructive",
      ".bn.dark .hover\\:text-destructive:hover",
    ]) {
      expect(colourFor(sel), sel).toBe("var(--bn-danger)");
    }
  });

  it("never recolours the fills (bg-primary, bg-destructive keep white-on-fill)", () => {
    const css = readTokensCss();
    expect(css).not.toMatch(/\.bg-primary|\.bg-destructive/);
  });
});
